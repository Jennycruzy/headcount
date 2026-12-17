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
 * The word comes from three numbers of the ranked list:
 *  - the top score (how close the first idea is in absolute terms),
 *  - the gap between the first and second idea,
 *  - the standout: how far the first idea sits above the next four,
 *  - how alike the first two ideas are (closeness), which raises the gap "very likely" needs.
 * "no match" needs a low top score or no standout, so a request with no idea in the list is refused even when it
 * resembles a few ideas. "very likely" and "likely" each need a wide enough gap AND a high enough top score.
 */
function confidenceWord(score, margin, standout, params = DEFAULTS, closeness = 0, keywordAgrees = true) {
  if (score < params.floor || standout < params.standoutFloor) return 'no match';
  // When the first two ideas are alike on their own, "very likely" needs a wider gap: close sister ideas are easy to mix up.
  const veryGap = closeness >= params.closeIdeas ? Math.max(params.veryLikelyMargin, params.veryLikelyCloseMargin) : params.veryLikelyMargin;
  if (margin >= veryGap && score >= params.veryLikelyScore) return 'very likely';
  // "Likely" also needs the keyword score alone to put the same idea first: when meaning and keywords disagree, a person should check.
  if (margin >= params.likelyMargin && score >= params.likelyScore && (keywordAgrees || !params.likelyNeedsKeyword)) return 'likely';
  return 'check';
}

/**
 * Rank every idea for one request.
 * @param {{title:string,text?:string}} request
 * @param {Float32Array} qVec embedding of requestEmbeddingText(request)
 * @returns {{matches: {id:string,key:string,title:string,score:number,semantic:number,keyword:number}[], confidence:string, noMatch:boolean, margin:number, standout:number}}
 */
function matchRequest(index, request, qVec, options = {}) {
  const params = { ...DEFAULTS, ...(options.params || {}) };
  const n = options.top || 3;
  const exclude = options.exclude || null;
  // Keyword score: half from the whole request, half from its title alone (a short title is the clearest ask).
  const kwFull = index.bm25.score(`${request.title} ${String(request.text || '').slice(0, 200)}`);
  const kwTitle = index.bm25.score(request.title);
  const all = index.docs.map((doc, i) => {
    const semantic = semanticScore(doc, qVec);
    const full = kwFull.bound ? kwFull.scores[i] / kwFull.bound : 0;
    const titleOnly = kwTitle.bound ? kwTitle.scores[i] / kwTitle.bound : 0;
    const keyword = 0.5 * full + 0.5 * titleOnly;
    return { i, id: doc.id, key: doc.key, title: doc.title, semantic, keyword, score: semantic + params.keywordWeight * keyword };
  }).filter((x) => !exclude || !exclude.has(x.id));
  all.sort((a, b) => b.score - a.score);
  const matches = all.slice(0, n).map(({ i, ...rest }) => rest);
  const top = all.length ? all[0].score : 0;
  const margin = all.length > 1 ? top - all[1].score : top;
  const next = all.slice(1, 5).map((x) => x.score);
  const standout = next.length ? top - next.reduce((a, b) => a + b, 0) / next.length : top;
  // How alike the first two ideas are on their own (title against title). Close sister ideas are easy to mix up.
  const closeness = all.length > 1 ? dot(index.docs[all[0].i].titleVec, index.docs[all[1].i].titleVec) : 0;
  // Does the keyword score alone also put this idea first? (BM25 over the idea's words and the request's words.)
  const keywordFirst = all.length ? all.reduce((b, x) => (x.keyword > b.keyword ? x : b), all[0]) : null;
  const keywordAgrees = !!(keywordFirst && keywordFirst.keyword > 0 && keywordFirst.i === all[0].i);
  const confidence = all.length ? confidenceWord(top, margin, standout, params, closeness, keywordAgrees) : 'no match';
  return { matches, confidence, noMatch: confidence === 'no match', margin, standout, closeness, keywordAgrees };
}

/** Keyword-only ranking over idea titles (the baseline a plain search would give). */
function keywordRank(titles, queryTextValue) {
  const bm = createBm25(titles.map((t) => words(t)));
  const { scores } = bm.score(queryTextValue);
  return [...scores].map((s, i) => [i, s]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
}

module.exports = { embedIdeas, createIndex, matchRequest, requestEmbeddingText, confidenceWord, semanticScore, keywordRank, DEFAULTS, dot };
