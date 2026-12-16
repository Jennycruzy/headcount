'use strict';
// Self-test: hide the links the team already made, find each request's idea again, and score the matcher
// next to keyword search. Reads only; it writes nothing to Jira and changes no count.
const crypto = require('crypto');
const { words } = require('../matcher/bm25');
const { createIndex, matchRequest, requestEmbeddingText, keywordRank } = require('../matcher/matcher');
const { SOURCE_PROPERTY, toIssue, walkToIdeas } = require('./counting');
const { readIssues, FIELDS } = require('./recover');
const { requestText } = require('./text');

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
 * The headline is the cold run: every request is taken off its idea, so each idea is known by its title alone, and the
 * request has to find it. The run with the team's links kept (only the tested request hidden) is reported next to it.
 * The misses listed are the cold run's, all of them.
 * @param {{ jira: object, embedder: {embed: Function}, index: object, projects: string[] }} args
 * Requests come from the links on the site: every closed or linked request that leads to an open idea.
 */
async function selfTest({ jira, embedder, index, projects, max = MAX_REQUESTS, onProgress = async () => {} }) {
  const { issues } = await readIssues({ jira, projects });
  const known = new Set(index.docs.map((d) => d.key));
  const publicOf = new Map(index.docs.map((d) => [d.key, d.source || d.key]));
  const ideaPublic = (k) => publicOf.get(k) || k;
  const cases = [];
  for (const issue of issues.values()) {
    if (issue.isIdea) continue;
    const walk = walkToIdeas(issue.key, issues);
    // A request can lead to several ideas; each is a right answer. Their order on a site depends on the order links were made in,
    // so they are put in a fixed order (by the idea's public key) and the first of them is the one shown for a miss.
    const ideas = walk.ideas.filter((k) => known.has(k)).sort((a, b) => ideaPublic(a).localeCompare(ideaPublic(b)));
    if (ideas.length) cases.push({ request: issue, ideas });
  }
  const chosen = chooseCases(cases, max);
  const ideaTitles = index.docs.map((d) => d.title);
  const keyOf = (i) => index.docs[i].key;
  let withFirst = 0; let withTop3 = 0; let kw1 = 0; let kw3 = 0; let coldFirst = 0; let coldTop3 = 0;
  const misses = [];
  const rows = [];
  const byWord = { 'very likely': { n: 0, right: 0 }, likely: { n: 0, right: 0 }, check: { n: 0, right: 0 }, 'no match': { n: 0, right: 0 } };
  for (let n = 0; n < chosen.length; n++) {
    const { request, ideas } = chosen[n];
    const right = new Set(ideas);
    const idea = ideas[0];
    const req = requestText(request.summary, null);
    const [q] = await embedder.embed([requestEmbeddingText(req)]);
    // The hard run: every request taken off its idea, so each idea is known by its own title only.
    const cold = matchRequest(withoutRequests(index, ideas), req, q, { top: 3 });
    const coldOk1 = !!(cold.matches[0] && right.has(cold.matches[0].key));
    const coldOk3 = cold.matches.some((m) => right.has(m.key));
    coldFirst += coldOk1 ? 1 : 0; coldTop3 += coldOk3 ? 1 : 0;
    byWord[cold.confidence].n += 1; byWord[cold.confidence].right += coldOk1 ? 1 : 0;
    // The easy run, kept as one sentence: only this request hidden, its sister requests stay on the idea.
    const warm = matchRequest(withoutRequest(index, ideas, publicKey(request)), req, q, { top: 3 });
    withFirst += warm.matches[0] && right.has(warm.matches[0].key) ? 1 : 0;
    withTop3 += warm.matches.some((m) => right.has(m.key)) ? 1 : 0;
    const kw = keywordRank(ideaTitles, req.title).slice(0, 3).map(keyOf);
    kw1 += right.has(kw[0]) ? 1 : 0; kw3 += kw.some((k) => right.has(k)) ? 1 : 0;
    rows.push({ request: publicKey(request), idea, ideas: ideas.length, cold: coldOk1, coldTop3: coldOk3, keyword: right.has(kw[0]), word: cold.confidence });
    if (!coldOk1) {
      const truth = index.docs.find((d) => d.key === idea);
      misses.push({ request: request.key, publicKey: publicKey(request), title: request.summary, url: request.url, truth: { key: idea, title: truth.title }, picked: cold.matches[0] ? { key: cold.matches[0].key, title: cold.matches[0].title } : null, inTop3: coldOk3, confidence: cold.confidence });
    }
    if ((n + 1) % 10 === 0) await onProgress({ done: n + 1, total: chosen.length });
  }
  const total = chosen.length;
  // The headline is the cold run. `withLinks` is the flattering one: sister requests share titles with the tested request.
  return {
    n: total,
    cold: { firstPick: pct(coldFirst, total), top3: pct(coldTop3, total), firstPickCount: coldFirst, top3Count: coldTop3 },
    keywordFirst: pct(kw1, total), keywordTop3: pct(kw3, total), keywordFirstCount: kw1, keywordTop3Count: kw3,
    withLinks: { firstPick: pct(withFirst, total), top3: pct(withTop3, total), firstPickCount: withFirst, top3Count: withTop3 },
    byWord, misses, rows,
  };
}

module.exports = { selfTest, chooseCases, publicKey, withoutRequest, withoutRequests, MAX_REQUESTS };
