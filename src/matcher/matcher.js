'use strict';
// Finds the idea a request belongs to. Code decides: keyword score plus embedding similarity,
// a confidence word from calibrated thresholds, and "no match" below a floor.
const { createBm25, words } = require('./bm25');
const { queryText } = require('./embedder');
const calibration = require('./calibration.json');

const DEFAULTS = calibration.params;

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** The three kinds of text an idea is embedded from. */
function ideaTexts(idea) {
  const title = idea.title;
  const desc = String(idea.description || '').slice(0, 300);
  return {
    title,
    titleDescription: desc ? `${title}. ${desc}` : null,
    linked: (idea.linkedRequestTitles || []).filter(Boolean),
  };
}

/**
 * Embeds every idea. Returns documents ready for createIndex.
 * @param {{id:string,key?:string,title:string,description?:string,linkedRequestTitles?:string[]}[]} ideas
 * @param {{embed:(texts:string[])=>Promise<Float32Array[]>}} embedder
 * @param {(texts:string[])=>Promise<Float32Array[]>} [embedFn] override, so callers can cache vectors
 */
async function embedIdeas(ideas, embedder, embedFn) {
  const embed = embedFn || embedder.embed;
  const texts = ideas.map(ideaTexts);
  const flat = [];
  const slots = texts.map((t) => {
    const s = { title: flat.length };
    flat.push(t.title);
    if (t.titleDescription) { s.td = flat.length; flat.push(t.titleDescription); }
    s.linked = t.linked.map((x) => { flat.push(x); return flat.length - 1; });
    return s;
  });
  const vecs = await embed(flat);
  return ideas.map((idea, i) => ({
    id: idea.id,
    key: idea.key || idea.id,
    title: idea.title,
    titleVec: vecs[slots[i].title],
    titleDescriptionVec: slots[i].td === undefined ? null : vecs[slots[i].td],
    linkedVecs: slots[i].linked.map((j) => vecs[j]),
    words: words([idea.title, idea.description || '', ...texts[i].linked].join(' ')),
  }));
}

/** @param {ReturnType<typeof embedIdeas> extends Promise<infer T> ? T : never} docs */
function createIndex(docs) {
  return { docs, bm25: createBm25(docs.map((d) => d.words)) };
}

/** Text to embed for a request. */
const requestEmbeddingText = (request) => queryText(request.title, request.text);

/** Highest similarity between the request vector and any vector that describes the idea. */
function semanticScore(doc, q) {
  let best = dot(q, doc.titleVec);
  if (doc.titleDescriptionVec) best = Math.max(best, dot(q, doc.titleDescriptionVec));
  for (const v of doc.linkedVecs) best = Math.max(best, dot(q, v));
  return best;
}

/**
 * The word comes from two numbers: the top score (below the floor the request has no idea in the list)
 * and the gap between the first and second idea (a wide gap means the first pick stands alone).
 */
function confidenceWord(score, margin, params = DEFAULTS) {
  if (score < params.floor) return 'no match';
  if (margin >= params.veryLikelyMargin) return 'very likely';
  if (margin >= params.likelyMargin) return 'likely';
  return 'check';
}

/**
 * Rank every idea for one request.
 * @param {{title:string,text?:string}} request
 * @param {Float32Array} qVec embedding of requestEmbeddingText(request)
 * @returns {{matches: {id:string,key:string,title:string,score:number,semantic:number,keyword:number}[], confidence:string, noMatch:boolean, margin:number}}
 */
function matchRequest(index, request, qVec, options = {}) {
  const params = { ...DEFAULTS, ...(options.params || {}) };
  const n = options.top || 3;
  const exclude = options.exclude || null;
  const kw = index.bm25.score(`${request.title} ${String(request.text || '').slice(0, 200)}`);
  const all = index.docs.map((doc, i) => {
    const semantic = semanticScore(doc, qVec);
    const keyword = kw.bound ? kw.scores[i] / kw.bound : 0;
    return { i, id: doc.id, key: doc.key, title: doc.title, semantic, keyword, score: semantic + params.keywordWeight * keyword };
  }).filter((x) => !exclude || !exclude.has(x.id));
  all.sort((a, b) => b.score - a.score);
  const matches = all.slice(0, n).map(({ i, ...rest }) => rest);
  const top = all.length ? all[0].score : 0;
  const margin = all.length > 1 ? top - all[1].score : top;
  const confidence = all.length ? confidenceWord(top, margin, params) : 'no match';
  return { matches, confidence, noMatch: confidence === 'no match', margin };
}

/** Keyword-only ranking over idea titles (the baseline a plain search would give). */
function keywordRank(titles, queryTextValue) {
  const bm = createBm25(titles.map((t) => words(t)));
  const { scores } = bm.score(queryTextValue);
  return [...scores].map((s, i) => [i, s]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
}

module.exports = { embedIdeas, createIndex, matchRequest, requestEmbeddingText, confidenceWord, semanticScore, keywordRank, DEFAULTS, dot };
