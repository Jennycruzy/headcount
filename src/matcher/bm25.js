'use strict';
// Keyword scoring (BM25) over idea text.

const STOP = new Set('the and for with ability allow issue issues jira confluence add able should want would when that this from have can not spark support use'.split(' '));
const K1 = 1.2;
const B = 0.75;

/** Lower-case words of three or more letters in any alphabet, without filler words. */
const words = (s) => (String(s || '').toLowerCase().match(/\p{L}{3,}/gu) || []).filter((w) => !STOP.has(w));

/** @param {string[][]} docs word lists, one per idea */
function createBm25(docs) {
  const N = docs.length;
  const df = new Map();
  const tfs = docs.map((d) => {
    const tf = new Map();
    for (const w of d) tf.set(w, (tf.get(w) || 0) + 1);
    for (const w of tf.keys()) df.set(w, (df.get(w) || 0) + 1);
    return tf;
  });
  const lens = docs.map((d) => d.length);
  const avg = lens.reduce((a, b) => a + b, 0) / Math.max(1, N);
  const idf = (w) => Math.log(1 + (N - (df.get(w) || 0) + 0.5) / ((df.get(w) || 0) + 0.5));

  /** Returns Float64Array of scores (one per idea) and the best score a document could reach. */
  function score(queryText) {
    const q = [...new Set(words(queryText))];
    const out = new Float64Array(N);
    let bound = 0;
    for (const w of q) if (df.has(w)) bound += idf(w) * (K1 + 1);
    if (!bound) return { scores: out, bound: 0 };
    for (const w of q) {
      if (!df.has(w)) continue;
      const i = idf(w);
      for (let d = 0; d < N; d++) {
        const tf = tfs[d].get(w);
        if (!tf) continue;
        out[d] += (i * tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * lens[d]) / avg));
      }
    }
    return { scores: out, bound };
  }
  return { score, size: N };
}

module.exports = { createBm25, words };
