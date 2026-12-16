import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { packVector, unpackVector } = require('../src/matcher/vectors.js');

const randomUnit = (seed, n = 384) => {
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 - 0.5; };
  const v = Float32Array.from({ length: n }, rnd);
  const norm = Math.hypot(...v);
  return v.map((x) => x / norm);
};
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

describe('packed vectors', () => {
  it('take 388 bytes and come back with cosine above 0.999', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const v = randomUnit(seed);
      const text = packVector(v);
      expect(Buffer.from(text, 'base64').length).toBe(388);
      const back = unpackVector(text);
      expect(dot(v, back)).toBeGreaterThan(0.999);
      expect(Math.abs(dot(back, back) - 1)).toBeLessThan(1e-5);
    }
  });
  it('keep the order of similarity between vectors', () => {
    const a = randomUnit(1); const b = randomUnit(2);
    const mix = a.map((x, i) => 0.9 * x + 0.1 * b[i]);
    const n = Math.hypot(...mix);
    const m = mix.map((x) => x / n);
    expect(dot(unpackVector(packVector(m)), unpackVector(packVector(a)))).toBeGreaterThan(dot(unpackVector(packVector(m)), unpackVector(packVector(b))));
  });
});
