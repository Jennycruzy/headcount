'use strict';
// Self-test: hide the links the team already made, find each request's idea again, and score the matcher
// next to keyword search. Reads only; it writes nothing to Jira and changes no count.
const crypto = require('crypto');
const { words } = require('../matcher/bm25');
const { createIndex, matchRequest, requestEmbeddingText, keywordRank } = require('../matcher/matcher');
const { SOURCE_PROPERTY, toIssue, walkToIdeas } = require('./counting');
const { readIssues, FIELDS } = require('./recover');
const { requestText } = require('./text');
const { MIN_LINKS, smallProject } = require('./config');

const MAX_REQUESTS = 100;

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const spread = (key) => crypto.createHash('sha256').update(key).digest('hex');

/** The key a request has in the public tracker (a sample request) or on the site (a request the team filed). The matcher's index speaks in this key. */
const publicKey = (issue) => (issue.source && issue.source.key) || issue.key;

/**
 * Picks the requests to test by a fixed rule that does not depend on this site: the first `max` by sha256 of the public key.
 * Keys on a site depend on the order the issues were created in, so ordering by them would test a different 100 on every site.
 * @param {{request: object, idea: string}[]} cases
 */
function chooseCases(cases, max = MAX_REQUESTS) {
  return [...cases].sort((a, b) => spread(publicKey(a.request)).localeCompare(spread(publicKey(b.request)))).slice(0, max);
}

/** The index as it was before one request was linked: that request's vector and words are removed from its idea. */
function withoutRequest(index, ideaKeys, requestKey) {
  const from = new Set([].concat(ideaKeys));
  const docs = index.docs.map((d) => {
    if (!from.has(d.key)) return d;
    const at = (d.linkedMeta || []).findIndex((m) => m.key === requestKey);
    if (at < 0) return d;
    const meta = d.linkedMeta.filter((_, i) => i !== at);
    return { ...d, linkedMeta: meta, linkedVecs: d.linkedVecs.filter((_, i) => i !== at), words: words([d.baseText || d.title, ...meta.map((m) => m.title)].join(' ')) };
  });
  return createIndex(docs);
}

/** The index with every request taken off one idea, so that idea is known by its own title and description only. */
function withoutRequests(index, ideaKeys) {
  const from = new Set([].concat(ideaKeys));
  const docs = index.docs.map((d) => (!from.has(d.key) ? d : { ...d, linkedMeta: [], linkedVecs: [], words: words(d.baseText || d.title) }));
  return createIndex(docs);
}

/**
 * The index as it stood the moment a request was filed: each idea keeps only the requests that were filed before it
 * (and so were already linked to it), and the tested request itself is hidden everywhere.
 * `createdOf` maps a request's key in the index to the time it was filed; a request with no known time is left out.
 */
function asOfIndex(index, createdOf, requestKey, filed) {
  const cut = Date.parse(filed);
  const docs = index.docs.map((d) => {
    const meta = d.linkedMeta || [];
    const keep = meta.map((m, i) => i).filter((i) => {
      const t = Date.parse(createdOf.get(meta[i].key));
      return meta[i].key !== requestKey && t < cut;
    });
    if (keep.length === meta.length) return d;
    const kept = keep.map((i) => meta[i]);
    return { ...d, linkedMeta: kept, linkedVecs: keep.map((i) => d.linkedVecs[i]), words: words([d.baseText || d.title, ...kept.map((m) => m.title)].join(' ')) };
  });
  return createIndex(docs);
}

/** What keyword search sees of each idea: its title and the titles of the requests linked to it. */
const keywordTexts = (idx) => idx.docs.map((d) => [d.baseText || d.title, ...(d.linkedMeta || []).map((m) => m.title)].join(' '));

const emptyWords = () => ({ 'very likely': { n: 0, right: 0 }, likely: { n: 0, right: 0 }, check: { n: 0, right: 0 }, 'no match': { n: 0, right: 0 } });
const tally = (a, b, total) => ({ firstPick: pct(a, total), top3: pct(b, total), firstPickCount: a, top3Count: b });

/**
 * "As it would have happened": the chosen requests are replayed in the order they were filed. Each is matched using only the
 * links that existed before it was filed (earlier requests linked to an idea sharpen it; later ones and the request itself
 * are hidden). This is the daily use, and keyword search gets the same text. The run is read-only.
 * The second line is the harder cold run: every request is taken off its idea first, so each idea is known by its title alone.
 * The misses listed are the replay's, all of them.
 * Requests come from the links on the site: every closed or linked request that leads to an open idea.
 * @param {{ jira: object, embedder: {embed: Function}, index: object, projects: string[] }} args
 */
async function selfTest({ jira, embedder, index, projects, config = null, minLinks = MIN_LINKS, max = MAX_REQUESTS, onProgress = async () => {} }) {
  const { issues } = await readIssues({ jira, projects, config });
  const known = new Set(index.docs.map((d) => d.key));
  const publicOf = new Map(index.docs.map((d) => [d.key, d.source || d.key]));
  const ideaPublic = (k) => publicOf.get(k) || k;
  const createdOf = new Map();
  for (const issue of issues.values()) if (issue.isRequest && issue.created) createdOf.set(publicKey(issue), issue.created);
  const cases = [];
  for (const issue of issues.values()) {
    if (!issue.isRequest) continue;
    const walk = walkToIdeas(issue.key, issues);
    // A request can lead to several ideas; each is a right answer. Their order on a site depends on the order links were made in,
    // so they are put in a fixed order (by the idea's public key) and the first of them is the one shown for a miss.
    const ideas = walk.ideas.filter((k) => known.has(k)).sort((a, b) => ideaPublic(a).localeCompare(ideaPublic(b)));
    if (ideas.length && issue.created) cases.push({ request: issue, ideas });
  }
  // Too few links to test anything: say so, and do not run.
  if (cases.length < minLinks) return { n: cases.length, tooFew: true, needed: minLinks, message: smallProject({ links: cases.length }, { minLinks }).selftest, misses: [], rows: [] };
  // The 100 are picked by a fixed rule, then replayed in the order they were filed.
  const chosen = chooseCases(cases, max).sort((a, b) => Date.parse(a.request.created) - Date.parse(b.request.created) || publicKey(a.request).localeCompare(publicKey(b.request)));
  const ideaTitles = index.docs.map((d) => d.title);
  const keyOf = (i) => index.docs[i].key;
  const c = { replay1: 0, replay3: 0, kwReplay1: 0, kwReplay3: 0, cold1: 0, cold3: 0, kwCold1: 0, kwCold3: 0 };
  const misses = [];
  const rows = [];
  const byWord = emptyWords();
  const byWordCold = emptyWords();
  for (let n = 0; n < chosen.length; n++) {
    const { request, ideas } = chosen[n];
    const right = new Set(ideas);
    const idea = ideas[0];
    const pub = publicKey(request);
    const req = requestText(request.summary, null);
    const [q] = await embedder.embed([requestEmbeddingText(req)]);
    // As it would have happened: only links from requests filed before this one.
    const past = asOfIndex(index, createdOf, pub, request.created);
    const replay = matchRequest(past, req, q, { top: 3 });
    const r1 = !!(replay.matches[0] && right.has(replay.matches[0].key));
    const r3 = replay.matches.some((m) => right.has(m.key));
    c.replay1 += r1 ? 1 : 0; c.replay3 += r3 ? 1 : 0;
    byWord[replay.confidence].n += 1; byWord[replay.confidence].right += r1 ? 1 : 0;
    const kwPast = keywordRank(keywordTexts(past), req.title).slice(0, 3).map(keyOf);
    const k1 = right.has(kwPast[0]); const k3 = kwPast.some((k) => right.has(k));
    c.kwReplay1 += k1 ? 1 : 0; c.kwReplay3 += k3 ? 1 : 0;
    // The hard run: every request taken off its idea, so each idea is known by its own title only.
    const cold = matchRequest(withoutRequests(index, ideas), req, q, { top: 3 });
    const c1 = !!(cold.matches[0] && right.has(cold.matches[0].key));
    const c3 = cold.matches.some((m) => right.has(m.key));
    c.cold1 += c1 ? 1 : 0; c.cold3 += c3 ? 1 : 0;
    byWordCold[cold.confidence].n += 1; byWordCold[cold.confidence].right += c1 ? 1 : 0;
    const kwCold = keywordRank(ideaTitles, req.title).slice(0, 3).map(keyOf);
    c.kwCold1 += right.has(kwCold[0]) ? 1 : 0; c.kwCold3 += kwCold.some((k) => right.has(k)) ? 1 : 0;
    rows.push({
      request: pub, idea, ideas: ideas.length, filed: request.created,
      replay: r1, replayTop3: r3, word: replay.confidence, margin: replay.margin, score: replay.matches[0] ? replay.matches[0].score : 0, keyword: k1, cold: c1, coldTop3: c3, coldWord: cold.confidence,
    });
    if (!r1) {
      const truth = index.docs.find((d) => d.key === idea);
      misses.push({ request: request.key, publicKey: pub, title: request.summary, url: request.url, filed: request.created, truth: { key: idea, title: truth.title }, picked: replay.matches[0] ? { key: replay.matches[0].key, title: replay.matches[0].title } : null, inTop3: r3, confidence: replay.confidence });
    }
    if ((n + 1) % 10 === 0) await onProgress({ done: n + 1, total: chosen.length });
  }
  const total = chosen.length;
  const filed = chosen.map((x) => x.request.created.slice(0, 10)).sort();
  return {
    n: total,
    filedFrom: filed[0] || null, filedTo: filed[filed.length - 1] || null,
    replay: tally(c.replay1, c.replay3, total),
    keyword: tally(c.kwReplay1, c.kwReplay3, total),
    cold: tally(c.cold1, c.cold3, total),
    keywordCold: tally(c.kwCold1, c.kwCold3, total),
    byWord, byWordCold, misses, rows,
  };
}

module.exports = { selfTest, chooseCases, publicKey, withoutRequest, withoutRequests, asOfIndex, MAX_REQUESTS };
