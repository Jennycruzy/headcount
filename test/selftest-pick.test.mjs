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
