'use strict';
// The sample backlog: public ideas from jira.atlassian.com with the requests closed against them.
// Vectors are computed once with the shipped embedder (scripts/build-sample-vectors.mjs).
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

module.exports = { buildSampleIndex };
