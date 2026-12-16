'use strict';
// The sample backlog: public ideas from jira.atlassian.com with the requests closed against them.
// Vectors are computed once with the shipped embedder (scripts/build-sample-vectors.mjs).
const crypto = require('crypto');
const { words } = require('./matcher/bm25');
const { createIndex } = require('./matcher/matcher');
const { unpackVector } = require('./matcher/vectors');

/**
 * Builds the matcher index for the sample from the snapshot and its packed vectors.
 * With a key map (public key -> key on this site) only the ideas that exist on the site are included,
 * and the index speaks in the site's keys.
 */
function buildSampleIndex(snapshot, vectors, keyMap = null) {
  const docs = snapshot.ideas.filter((idea) => !keyMap || keyMap.has(idea.key)).map((idea) => {
    const v = vectors[idea.key];
    const key = keyMap ? keyMap.get(idea.key) : idea.key;
    return {
      id: key,
      key,
      source: idea.key,
      title: idea.title,
      baseText: idea.title,
      linkedMeta: idea.requests.map((r) => ({ key: r.key, title: r.title })),
      titleVec: unpackVector(v.title),
      titleDescriptionVec: null,
      linkedVecs: v.requests.map(unpackVector),
      words: words([idea.title, ...idea.requests.map((r) => r.title)].join(' ')),
    };
  });
  return createIndex(docs);
}

const HELD_BACK = 25;
const RECENT = 5;
const EXAMPLE_IDEA = 'JRACLOUD-87269';
const spread = (key) => crypto.createHash('sha256').update(key).digest('hex');
const bySpread = (a, b) => spread(a.key).localeCompare(spread(b.key));

/** The numbers a snapshot idea carries, recomputed from its own people and the requests it still has. */
function summarize(idea) {
  const set = new Set([idea.reporter, ...idea.commenters].filter(Boolean));
  let votes = 0;
  for (const r of idea.requests) { votes += r.votes; if (r.reporter) set.add(r.reporter); r.commenters.forEach((c) => set.add(c)); }
  return { votesShown: idea.votes, votesOnClosedRequests: votes, distinctPeople: set.size, closedRequests: idea.requests.length };
}

/**
 * Splits the bundled public data into what the sample loads as the team's backlog and what it holds back for the morning queue:
 *  - HELD_BACK real closed requests, taken out of their idea (not linked, not counted, not in the matcher's picture of the idea) and
 *    created open; their public answer is the idea they were closed into. Chosen by sha256 order of the key among the requests that
 *    were closed straight into one idea, are not the start of a chain, and whose idea keeps at least two other closed requests and
 *    is not the example idea. The matcher never has a say in the choice.
 *  - RECENT real recent public suggestions that have no idea in the sample (also by sha256 order).
 * Returns the snapshot and vectors the rest of the app uses; apply it once, to the raw files.
 */
function prepareSample(snapshot, vectors, { held: heldCount = HELD_BACK, recent: recentCount = RECENT } = {}) {
  const parentsOfRequests = new Set();
  const seenUnder = new Map();
  for (const idea of snapshot.ideas) for (const r of idea.requests) { parentsOfRequests.add(r.parent); seenUnder.set(r.key, (seenUnder.get(r.key) || 0) + 1); }
  const eligible = [];
  for (const idea of snapshot.ideas) {
    if (idea.key === EXAMPLE_IDEA || idea.requests.length < 3) continue;
    for (const r of idea.requests) {
      if (r.depth !== 1 || r.parent !== idea.key || seenUnder.get(r.key) !== 1 || parentsOfRequests.has(r.key)) continue;
      eligible.push({ ...r, answer: idea.key });
    }
  }
  const held = eligible.sort(bySpread).slice(0, heldCount);
  const heldKeys = new Set(held.map((h) => h.key));
  const ideas = snapshot.ideas.map((idea) => {
    if (!idea.requests.some((r) => heldKeys.has(r.key))) return idea;
    const keep = idea.requests.map((r, n) => [r, n]).filter(([r]) => !heldKeys.has(r.key));
    const next = { ...idea, requests: keep.map(([r]) => r) };
    next.summary = summarize(next);
    return next;
  });
  const cut = {};
  for (const idea of snapshot.ideas) {
    if (!idea.requests.some((r) => heldKeys.has(r.key))) { cut[idea.key] = vectors[idea.key]; continue; }
    cut[idea.key] = { ...vectors[idea.key], requests: vectors[idea.key].requests.filter((_, n) => !heldKeys.has(idea.requests[n].key)) };
  }
  const recent = [...(snapshot.incoming || [])].sort(bySpread).slice(0, recentCount);
  const heldBack = held.map((r) => ({ ...r, links: [] }));
  return {
    snapshot: { ...snapshot, ideas, heldBack, incoming: recent },
    vectors: cut,
    heldBack,
    recent,
  };
}

module.exports = { buildSampleIndex, prepareSample, summarize, HELD_BACK, RECENT, EXAMPLE_IDEA };
