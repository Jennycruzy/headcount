import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createBm25, words } = require('../src/matcher/bm25.js');
const { createIndex, matchRequest, confidenceWord, keywordRank } = require('../src/matcher/matcher.js');

// Tiny hand-made vectors so the blend can be tested without the model.
const unit = (...v) => { const n = Math.hypot(...v); return Float32Array.from(v.map((x) => x / n)); };

describe('words', () => {
  it('keeps words of 3 or more letters and drops filler words', () => {
    expect(words('Allow the Export of Spark data to CSV, please!')).toEqual(['export', 'data', 'csv', 'please']);
  });
});

describe('BM25', () => {
  const docs = [
    words('export board to spreadsheet'),
    words('export issues as pdf'),
    words('dark mode for the board'),
  ];
  const bm = createBm25(docs);
  it('ranks the document that shares the rarest words first', () => {
    const { scores } = bm.score('spreadsheet export');
    expect(scores[0]).toBeGreaterThan(scores[1]);
    expect(scores[0]).toBeGreaterThan(scores[2]);
    expect(scores[2]).toBe(0);
  });
  it('scores a rare word higher than a common one', () => {
    const rare = bm.score('spreadsheet').scores[0];
    const common = bm.score('board').scores[0];
    expect(rare).toBeGreaterThan(common);
  });
  it('returns a bound at or above the best possible document score', () => {
    const { scores, bound } = bm.score('export spreadsheet board');
    expect(Math.max(...scores)).toBeLessThanOrEqual(bound);
    expect(bound).toBeGreaterThan(0);
  });
  it('gives zero for words nobody uses', () => {
    const { scores, bound } = bm.score('zzzz qqqq');
    expect(bound).toBe(0);
    expect(Math.max(...scores)).toBe(0);
  });
});

describe('blend', () => {
  const docs = [
    { id: 'A', key: 'A-1', title: 'Export to spreadsheet', titleVec: unit(1, 0, 0), titleDescriptionVec: unit(0.9, 0.1, 0), linkedVecs: [], words: words('export to spreadsheet') },
    { id: 'B', key: 'B-1', title: 'Dark mode', titleVec: unit(0, 1, 0), titleDescriptionVec: null, linkedVecs: [unit(0.2, 0.2, 1)], words: words('dark mode') },
    { id: 'C', key: 'C-1', title: 'Offline use', titleVec: unit(0, 0, 1), titleDescriptionVec: null, linkedVecs: [], words: words('offline use') },
  ];
  const index = createIndex(docs);
  const params = { keywordWeight: 0.2, floor: 0.3, standoutFloor: -1, likelyMargin: 0.1, likelyScore: 0.3, veryLikelyMargin: 0.3, veryLikelyScore: 0.3 };

  it('uses the best of title, title with description, and linked request vectors', () => {
    const r = matchRequest(index, { title: 'zzz' }, unit(0.2, 0.2, 1), { params });
    const b = r.matches.find((m) => m.id === 'B');
    expect(b.semantic).toBeCloseTo(1, 5);
  });
  it('lets a linked request pull an idea to the top', () => {
    const r = matchRequest(index, { title: 'zzz' }, unit(0.2, 0.2, 1), { params });
    expect(r.matches[0].id).toBe('B');
  });
  it('adds the keyword score on top of the vector score', () => {
    const q = unit(1, 1, 0);
    const without = matchRequest(index, { title: 'nothing relevant' }, q, { params });
    const withKw = matchRequest(index, { title: 'spreadsheet export' }, q, { params });
    const a0 = without.matches.find((m) => m.id === 'A').score;
    const a1 = withKw.matches.find((m) => m.id === 'A').score;
    expect(a1).toBeGreaterThan(a0);
  });
  it('can let the keyword score decide between two close vectors', () => {
    const q = unit(1, 1, 0);
    const r = matchRequest(index, { title: 'spreadsheet export' }, q, { params: { ...params, keywordWeight: 1 } });
    expect(r.matches[0].id).toBe('A');
  });
  it('returns the top N, sorted, and can leave out ideas already rejected', () => {
    const r = matchRequest(index, { title: 'x' }, unit(1, 0.1, 0), { params, top: 2 });
    expect(r.matches).toHaveLength(2);
    expect(r.matches[0].score).toBeGreaterThanOrEqual(r.matches[1].score);
    const e = matchRequest(index, { title: 'x' }, unit(1, 0.1, 0), { params, exclude: new Set(['A']) });
    expect(e.matches.map((m) => m.id)).not.toContain('A');
  });
});

describe('confidence words', () => {
  const p = { floor: 0.5, standoutFloor: 0.04, likelyMargin: 0.06, likelyScore: 0.75, veryLikelyMargin: 0.05, veryLikelyScore: 0.88 };
  it('says no match when the top score is under the floor, however wide the gap', () => {
    expect(confidenceWord(0.49, 0.5, 0.5, p)).toBe('no match');
  });
  it('says no match when the first idea does not stand out from the next four, even with a high top score', () => {
    expect(confidenceWord(0.9, 0.06, 0.039, p)).toBe('no match');
    expect(confidenceWord(0.9, 0.06, 0.04, p)).toBe('very likely');
  });
  it('says check when the first pick does not stand clear of the second', () => {
    expect(confidenceWord(0.8, 0.0, 0.1, p)).toBe('check');
    expect(confidenceWord(0.8, 0.059, 0.1, p)).toBe('check');
  });
  it('asks "likely" to have the keyword score agree, and never changes "very likely" or "no match"', () => {
    const k = { ...p, likelyNeedsKeyword: true };
    expect(confidenceWord(0.8, 0.06, 0.1, k, 0, true)).toBe('likely');
    expect(confidenceWord(0.8, 0.06, 0.1, k, 0, false)).toBe('check');
    expect(confidenceWord(0.9, 0.06, 0.1, k, 0, false)).toBe('very likely');
    expect(confidenceWord(0.4, 0.06, 0.1, k, 0, false)).toBe('no match');
    // the shipped settings turn the rule on
    expect(require('../src/matcher/matcher.js').DEFAULTS.likelyNeedsKeyword).toBe(true);
  });
  it('reports whether the keyword score alone puts the same idea first', () => {
    const idx = createIndex([
      { id: 'a', key: 'a', title: 'pdf export', titleVec: Float32Array.from([1, 0]), titleDescriptionVec: null, linkedVecs: [], words: ['pdf', 'export'] },
      { id: 'b', key: 'b', title: 'dark theme', titleVec: Float32Array.from([0, 1]), titleDescriptionVec: null, linkedVecs: [], words: ['dark', 'theme'] },
    ]);
    expect(matchRequest(idx, { title: 'pdf export please' }, Float32Array.from([1, 0])).keywordAgrees).toBe(true);
    expect(matchRequest(idx, { title: 'pdf export please' }, Float32Array.from([0, 1])).keywordAgrees).toBe(false);
  });
  it('needs both the gap and the top score for likely', () => {
    expect(confidenceWord(0.8, 0.06, 0.1, p)).toBe('likely');
    expect(confidenceWord(0.74, 0.2, 0.2, p)).toBe('check');
    expect(confidenceWord(0.8, 0.059, 0.2, p)).toBe('check');
  });
  it('needs both the gap and the top score for very likely', () => {
    expect(confidenceWord(0.88, 0.05, 0.1, p)).toBe('very likely');
    expect(confidenceWord(0.87, 0.3, 0.3, p)).toBe('likely');
    expect(confidenceWord(0.95, 0.049, 0.3, p)).toBe('check');
    expect(confidenceWord(0.87, 0.05, 0.3, p)).toBe('check');
  });
  it('asks for a wider gap before very likely when the first two ideas are alike', () => {
    const c = { ...p, closeIdeas: 0.7, veryLikelyCloseMargin: 0.1 };
    expect(confidenceWord(0.92, 0.08, 0.2, c, 0.6)).toBe('very likely');
    expect(confidenceWord(0.92, 0.08, 0.2, c, 0.7)).toBe('likely');
    expect(confidenceWord(0.92, 0.1, 0.2, c, 0.9)).toBe('very likely');
    expect(confidenceWord(0.92, 0.08, 0.2, c)).toBe('very likely');
  });
  it('reports how alike the first two ideas are on the result', () => {
    const index = createIndex([
      { id: 'A', key: 'A', title: 'a', titleVec: unit(1, 0, 0), titleDescriptionVec: null, linkedVecs: [], words: ['a'] },
      { id: 'B', key: 'B', title: 'b', titleVec: unit(0.8, 0.6, 0), titleDescriptionVec: null, linkedVecs: [], words: ['b'] },
    ]);
    const r = matchRequest(index, { title: 'x' }, unit(1, 0, 0), { top: 2 });
    expect(r.closeness).toBeCloseTo(0.8, 1);
  });
  it('sets noMatch on the result when the top score is under the floor', () => {
    const index = createIndex([{ id: 'A', key: 'A', title: 'x', titleVec: unit(1, 0), titleDescriptionVec: null, linkedVecs: [], words: [] }]);
    const r = matchRequest(index, { title: 'y' }, unit(0, 1), { params: { keywordWeight: 0.2, ...p } });
    expect(r.noMatch).toBe(true);
    expect(r.confidence).toBe('no match');
  });
  it('reports the gap and the standout of the first idea', () => {
    const docs = [
      { id: 'A', key: 'A', title: 'a', titleVec: unit(1, 0), titleDescriptionVec: null, linkedVecs: [], words: [] },
      { id: 'B', key: 'B', title: 'b', titleVec: unit(0, 1), titleDescriptionVec: null, linkedVecs: [], words: [] },
    ];
    const r = matchRequest(createIndex(docs), { title: 'z' }, unit(1, 0), { params: { keywordWeight: 0, ...p, floor: 0.3 } });
    expect(r.margin).toBeCloseTo(1, 5);
    expect(r.standout).toBeCloseTo(1, 5);
    expect(r.confidence).toBe('very likely');
  });
  it('refuses a request that sits about equally close to several ideas', () => {
    const docs = ['A', 'B', 'C', 'D', 'E'].map((id, i) => ({ id, key: id, title: id, titleVec: unit(1, 0.01 * i), titleDescriptionVec: null, linkedVecs: [], words: [] }));
    const r = matchRequest(createIndex(docs), { title: 'z' }, unit(1, 0), { params: { keywordWeight: 0, ...p, floor: 0.3 } });
    expect(r.confidence).toBe('no match');
  });
});

describe('keyword baseline', () => {
  it('ranks titles by shared words', () => {
    const order = keywordRank(['dark mode', 'export spreadsheet', 'offline'], 'please export to a spreadsheet');
    expect(order[0]).toBe(1);
  });
});
