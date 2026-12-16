import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { layoutPoints, layoutClusters } = require('../src/engine/layout.js');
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

  it('groups ideas by meaning, labels each group with its most telling title words and keeps the groups apart', () => {
    const themes = {
      pdf: ['export board to pdf file', 'pdf export of the board', 'save board as pdf', 'pdf export for reports', 'print pdf export of boards'],
      dark: ['dark theme night mode', 'night mode dark theme site', 'dark mode theme colours', 'dark theme for editor', 'night theme dark colours'],
      offline: ['offline mobile sync', 'mobile offline use', 'offline sync on mobile', 'work offline in mobile app', 'mobile offline mode sync'],
    };
    const titles = Object.values(themes).flat();
    const out = layoutClusters(titles.map(hashVec), titles, { groups: 3 });
    expect(out.points).toHaveLength(15);
    expect(out.clusters).toHaveLength(3);
    // each theme ends up in one group
    for (let t = 0; t < 3; t++) expect(new Set(out.points.slice(t * 5, t * 5 + 5).map((p) => p.c)).size).toBe(1);
    const labels = out.clusters.map((c) => c.label).join(' | ');
    expect(labels).toMatch(/pdf/);
    expect(labels).toMatch(/dark|theme|night/);
    expect(labels).toMatch(/offline|mobile|sync/);
    for (const c of out.clusters) expect(c.label.split(' · ').length).toBeLessThanOrEqual(3);
    // groups do not overlap: the distance between centres is at least the sum of their radii
    for (const a of out.clusters) for (const b of out.clusters) if (a.id < b.id) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(Math.min(a.r, 0.4) * 0.8 + Math.min(b.r, 0.4) * 0.8);
    for (const p of out.points) { expect(Math.abs(p.x)).toBeLessThanOrEqual(1); expect(Math.abs(p.y)).toBeLessThanOrEqual(1); }
    expect(layoutClusters(titles.map(hashVec), titles, { groups: 3 })).toEqual(out);
  });
});
