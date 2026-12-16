'use strict';
// A tiny sample backlog and a word-hash embedder, so engine tests run without the model.
const { words } = require('../../src/matcher/bm25');
const { packVector } = require('../../src/matcher/vectors');

const h = (n) => n.toString(16).padStart(12, '0');
const D = '2020-01-01T00:00:00.000+0000';
const row = (key, title, extra = {}) => ({ key, title, url: `https://jira.example.test/browse/${key}`, created: D, resolved: null, status: 'Open', resolution: null, votes: 0, comments: 0, reporter: h(1), commenters: [], links: [], ...extra });

function tinySnapshot() {
  const ideas = [
    { ...row('PUB-1', 'Export boards to PDF', { reporter: h(1), commenters: [h(2), h(3)], votes: 40 }), requests: [
      { ...row('PUB-11', 'Save a board as a PDF file', { resolution: 'Duplicate', status: 'Closed', reporter: h(2), commenters: [h(4)], votes: 5 }), parent: 'PUB-1', depth: 1 },
      { ...row('PUB-12', 'PDF export of the board view', { resolution: 'Duplicate', status: 'Closed', reporter: h(5), votes: 3 }), parent: 'PUB-1', depth: 1 },
      { ...row('PUB-13', 'Print board to pdf', { resolution: 'Duplicate', status: 'Closed', reporter: h(6), commenters: [h(1)], votes: 2 }), parent: 'PUB-11', depth: 2 },
    ] },
    { ...row('PUB-2', 'Dark mode for the whole site', { reporter: h(7), votes: 90 }), requests: [
      { ...row('PUB-21', 'Night theme please', { resolution: 'Duplicate', status: 'Closed', reporter: h(1), votes: 9 }), parent: 'PUB-2', depth: 1 },
    ] },
    { ...row('PUB-3', 'Offline use of the mobile app', { reporter: h(8), commenters: [h(14), h(15), h(16)], votes: 10 }), requests: [] },
  ];
  return {
    source: 'https://jira.example.test', fetched: '2026-12-16', note: 'test', projects: ['PUB'],
    ideas,
    closedWithoutOpenIdea: [
      row('PUB-91', 'Roadmap with every issue type', { resolution: 'Duplicate', status: 'Closed', reporter: h(9), votes: 20, links: [{ type: 'Duplicate', direction: 'outward', key: 'PUB-92' }] }),
      row('PUB-92', 'Roadmap date ranges', { resolution: 'Fixed', status: 'Closed', reporter: h(10), votes: 50, links: [{ type: 'Duplicate', direction: 'inward', key: 'PUB-91' }] }),
    ],
    incoming: [
      row('PUB-101', 'Allow exporting a board as pdf', { reporter: h(11), votes: 1 }),
      row('PUB-102', 'Dark theme for the site', { reporter: h(12), votes: 0 }),
      row('PUB-103', 'Quantum computing integration', { reporter: h(13), votes: 0 }),
    ],
  };
}

/** Word-hash vectors: texts that share words are close. 48 numbers, unit length. */
const DIM = 48;
function hashVec(text) {
  const v = new Float32Array(DIM);
  for (const w of words(String(text).replace(/^Represent this sentence for searching relevant passages: /, ''))) {
    let x = 7; for (const c of w) x = (x * 31 + c.charCodeAt(0)) % 100003;
    v[x % DIM] += 1; v[(x * 7) % DIM] += 0.5;
  }
  let n = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1;
  return v.map((x) => x / n);
}
const fakeEmbedder = { embed: async (texts) => texts.map(hashVec) };

function tinyVectors(snapshot) {
  const out = {};
  for (const i of snapshot.ideas) out[i.key] = { title: packVector(hashVec(i.title)), requests: i.requests.map((r) => packVector(hashVec(r.title))) };
  return out;
}

module.exports = { tinySnapshot, tinyVectors, fakeEmbedder, hashVec, h };
