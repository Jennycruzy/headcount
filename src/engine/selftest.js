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

/** The index as it was before one request was linked: that request's vector and words are removed from its idea. */
function withoutRequest(index, ideaKey, requestKey) {
  const docs = index.docs.map((d) => {
    if (d.key !== ideaKey) return d;
    const at = (d.linkedMeta || []).findIndex((m) => m.key === requestKey);
    if (at < 0) return d;
    const meta = d.linkedMeta.filter((_, i) => i !== at);
    return { ...d, linkedMeta: meta, linkedVecs: d.linkedVecs.filter((_, i) => i !== at), words: words([d.baseText || d.title, ...meta.map((m) => m.title)].join(' ')) };
  });
  return createIndex(docs);
}

/** The index with every request taken off one idea, so that idea is known by its own title and description only. */
function withoutRequests(index, ideaKey) {
  const docs = index.docs.map((d) => (d.key !== ideaKey ? d : { ...d, linkedMeta: [], linkedVecs: [], words: words(d.baseText || d.title) }));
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
  const cases = [];
  for (const issue of issues.values()) {
    if (issue.isIdea) continue;
    const walk = walkToIdeas(issue.key, issues);
    // The first link leaving the request is the one a person made; the true idea is where the chain ends.
    if (walk.ideas.length && known.has(walk.ideas[0])) cases.push({ request: issue, idea: walk.ideas[0] });
  }
  cases.sort((a, b) => spread(a.request.key).localeCompare(spread(b.request.key)));
  const chosen = cases.slice(0, max);
  const ideaTitles = index.docs.map((d) => d.title);
  const keyOf = (i) => index.docs[i].key;
  let withFirst = 0; let withTop3 = 0; let kw1 = 0; let kw3 = 0; let coldFirst = 0; let coldTop3 = 0;
  const misses = [];
  const byWord = { 'very likely': { n: 0, right: 0 }, likely: { n: 0, right: 0 }, check: { n: 0, right: 0 }, 'no match': { n: 0, right: 0 } };
  for (let n = 0; n < chosen.length; n++) {
    const { request, idea } = chosen[n];
    const req = requestText(request.summary, null);
    const [q] = await embedder.embed([requestEmbeddingText(req)]);
    // The hard run: every request taken off its idea, so each idea is known by its own title only.
    const cold = matchRequest(withoutRequests(index, idea), req, q, { top: 3 });
    const coldOk1 = !!(cold.matches[0] && cold.matches[0].key === idea);
    const coldOk3 = cold.matches.some((m) => m.key === idea);
    coldFirst += coldOk1 ? 1 : 0; coldTop3 += coldOk3 ? 1 : 0;
    byWord[cold.confidence].n += 1; byWord[cold.confidence].right += coldOk1 ? 1 : 0;
    // The easy run, kept as one sentence: only this request hidden, its sister requests stay on the idea.
    const warm = matchRequest(withoutRequest(index, idea, request.key), req, q, { top: 3 });
    withFirst += warm.matches[0] && warm.matches[0].key === idea ? 1 : 0;
    withTop3 += warm.matches.some((m) => m.key === idea) ? 1 : 0;
    const kw = keywordRank(ideaTitles, req.title).slice(0, 3).map(keyOf);
    kw1 += kw[0] === idea ? 1 : 0; kw3 += kw.includes(idea) ? 1 : 0;
    if (!coldOk1) {
      const truth = index.docs.find((d) => d.key === idea);
      misses.push({ request: request.key, title: request.summary, url: request.url, truth: { key: idea, title: truth.title }, picked: cold.matches[0] ? { key: cold.matches[0].key, title: cold.matches[0].title } : null, inTop3: coldOk3, confidence: cold.confidence });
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
    byWord, misses,
  };
}

module.exports = { selfTest, withoutRequest, withoutRequests, MAX_REQUESTS };
