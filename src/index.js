const Resolver = require('@forge/resolver').default;
const { createEmbedder } = require('./matcher/embedder');
const { matchRequest, requestEmbeddingText } = require('./matcher/matcher');
const { buildSampleIndex } = require('./sample');
const snapshot = require('../app/sample/snapshot.json');
const vectors = require('../app/sample/vectors.json');

const resolver = new Resolver();
const MODEL = 'bge-small-en-v1.5 (8-bit)';

let embedderPromise = null;
let index = null;

/** Loads the model once per function instance. */
function embedder() {
  if (!embedderPromise) embedderPromise = createEmbedder(require('./matcher/generated'));
  return embedderPromise;
}

function sampleIndex() {
  if (!index) index = buildSampleIndex(snapshot, vectors);
  return index;
}

resolver.define('health', async () => ({ ready: true, ideas: snapshot.ideas.length, model: MODEL }));

resolver.define('match', async ({ payload }) => {
  const title = String((payload && payload.title) || '').trim().slice(0, 300);
  const text = String((payload && payload.text) || '').trim().slice(0, 1000);
  if (!title) return { matches: [], confidence: 'no match', noMatch: true, ideas: sampleIndex().docs.length, tookMs: 0 };
  const started = Date.now();
  const [q] = await (await embedder()).embed([requestEmbeddingText({ title, text })]);
  const result = matchRequest(sampleIndex(), { title, text }, q, { top: 5 });
  return { ...result, ideas: sampleIndex().docs.length, tookMs: Date.now() - started };
});

exports.handler = resolver.getDefinitions();
