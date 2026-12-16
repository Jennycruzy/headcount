import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { layoutPoints } = require('../src/engine/layout.js');
const { hashVec } = require('./helpers/fixtures.js');

describe('layout', () => {
  it('places similar ideas nearer than unlike ones, inside [-1, 1]', () => {
    const texts = ['export board pdf', 'export board to pdf file', 'pdf export of the board', 'dark theme night mode', 'night mode dark theme site', 'offline mobile sync', 'mobile offline use'];
    const pts = layoutPoints(texts.map(hashVec));
    const d = (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
    expect(d(0, 1)).toBeLessThan(d(0, 3));
    expect(d(3, 4)).toBeLessThan(d(3, 5));
    for (const p of pts) { expect(Math.abs(p.x)).toBeLessThanOrEqual(1); expect(Math.abs(p.y)).toBeLessThanOrEqual(1); }
  });
  it('is the same every time and pushes identical ideas apart', () => {
    const v = hashVec('same words');
    const a = layoutPoints([v, v, v]);
    expect(layoutPoints([v, v, v])).toEqual(a);
    expect(new Set(a.map((p) => `${p.x},${p.y}`)).size).toBe(3);
  });
});
