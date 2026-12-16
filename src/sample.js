'use strict';
// The sample backlog: public ideas from jira.atlassian.com with the requests closed against them.
// Vectors are computed once with the shipped embedder (scripts/build-sample-vectors.mjs).
const { words } = require('./matcher/bm25');
const { createIndex } = require('./matcher/matcher');
const { unpackVector } = require('./matcher/vectors');

/** Builds the matcher index for the sample from the snapshot and its packed vectors. */
function buildSampleIndex(snapshot, vectors) {
  const docs = snapshot.ideas.map((idea) => {
    const v = vectors[idea.key];
    return {
      id: idea.key,
      key: idea.key,
      title: idea.title,
      titleVec: unpackVector(v.title),
      titleDescriptionVec: null,
      linkedVecs: v.requests.map(unpackVector),
      words: words([idea.title, ...idea.requests.map((r) => r.title)].join(' ')),
    };
  });
  return createIndex(docs);
}

module.exports = { buildSampleIndex };
