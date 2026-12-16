import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chooseCases, publicKey } = require('../src/engine/selftest.js');

// The same public requests, filed on two sites in a different order, so the site keys differ.
const publicKeys = Array.from({ length: 300 }, (_, n) => `PUB-${1000 + n * 7}`);
const site = (order) => order.map((pub, n) => ({ request: { key: `HC-${n + 1}`, source: { key: pub } }, idea: 'x' }));
const forward = site(publicKeys);
const shuffled = site([...publicKeys].reverse().map((k, n, a) => a[(n * 37) % a.length]));

describe('which requests the self-test uses', () => {
  it('reads the public key of a sample request and the site key of any other', () => {
    expect(publicKey({ key: 'HC-5', source: { key: 'PUB-9' } })).toBe('PUB-9');
    expect(publicKey({ key: 'HC-5', source: null })).toBe('HC-5');
  });

  it('picks the same 100 requests on every site, whatever order the site made its keys in', () => {
    const a = chooseCases(forward, 100).map((c) => publicKey(c.request)).sort();
    const b = chooseCases(shuffled, 100).map((c) => publicKey(c.request)).sort();
    expect(a).toHaveLength(100);
    expect(b).toEqual(a);
  });

  it('is a fixed rule: the first 100 by sha256 of the public key, and the order of the input does not matter', () => {
    const a = chooseCases(forward, 100).map((c) => publicKey(c.request));
    const b = chooseCases([...forward].reverse(), 100).map((c) => publicKey(c.request));
    expect(b).toEqual(a);
    expect(chooseCases(forward, 10).map((c) => publicKey(c.request))).toEqual(a.slice(0, 10));
  });
});

describe('as it would have happened', () => {
  const { asOfIndex } = require('../src/engine/selftest.js');
  const { createIndex } = require('../src/matcher/matcher.js');
  const { words } = require('../src/matcher/bm25.js');
  const vec = () => new Float32Array(4);
  const doc = (key, title, linked) => ({
    id: key, key, title, baseText: title, titleVec: vec(), titleDescriptionVec: null,
    linkedMeta: linked.map(([k, t]) => ({ key: k, title: t })), linkedVecs: linked.map(vec), words: words([title, ...linked.map(([, t]) => t)].join(' ')),
  });
  const index = createIndex([doc('I-1', 'Export boards', [['R-1', 'pdf export'], ['R-2', 'download as csv'], ['R-3', 'save to excel']]), doc('I-2', 'Dark mode', [['R-4', 'night theme']])]);
  const createdOf = new Map([['R-1', '2020-01-01T00:00:00.000+0000'], ['R-2', '2021-01-01T00:00:00.000+0000'], ['R-3', '2022-01-01T00:00:00.000+0000'], ['R-4', '2019-06-01T00:00:00.000+0000']]);

  it('keeps only the requests filed before the tested one, and hides the request itself', () => {
    const past = asOfIndex(index, createdOf, 'R-2', '2021-01-01T00:00:00.000+0000');
    expect(past.docs[0].linkedMeta.map((m) => m.key)).toEqual(['R-1']);
    expect(past.docs[0].linkedVecs).toHaveLength(1);
    expect(past.docs[1].linkedMeta.map((m) => m.key)).toEqual(['R-4']);
  });

  it('gives keyword search the same earlier-links text, and nothing from later requests', () => {
    const past = asOfIndex(index, createdOf, 'R-3', '2022-01-01T00:00:00.000+0000');
    expect(past.docs[0].words).toContain('csv');
    expect(past.docs[0].words).not.toContain('excel');
  });

  it('knows nothing of the idea\'s later requests for the first request filed', () => {
    const past = asOfIndex(index, createdOf, 'R-1', '2020-01-01T00:00:00.000+0000');
    expect(past.docs[0].linkedMeta).toHaveLength(0);
    expect(past.docs[0].words).not.toContain('pdf');
  });

  it('leaves out a request whose filing time is unknown, and does not change the index it was given', () => {
    const partial = new Map([['R-1', '2020-01-01T00:00:00.000+0000']]);
    const past = asOfIndex(index, partial, 'R-9', '2030-01-01T00:00:00.000+0000');
    expect(past.docs[0].linkedMeta.map((m) => m.key)).toEqual(['R-1']);
    expect(index.docs[0].linkedMeta).toHaveLength(3);
  });
});
