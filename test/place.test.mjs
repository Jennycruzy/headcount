import { describe, it, expect } from 'vitest';
const { hit, firstFree, themeSpots, besideSpots } = await import('../static/headcount-ui/src/place.ts');

const W = 596; const H = 680;
describe('placing the words on the Map', () => {
  it('never puts two labels on each other, however crowded the Map is', () => {
    const taken = [{ x0: 0, y0: 0, x1: W, y1: 54 }]; const fixed = taken.length;
    for (let i = 0; i < 120; i++) {
      const x = (i * 97) % W; const y = 60 + ((i * 53) % 560);
      firstFree(i % 2 ? themeSpots(x, y, 110) : besideSpots(x, y, 150, 10, x > W / 2), taken, W, H);
    }
    expect(taken.length).toBeGreaterThan(fixed + 10);
    taken.forEach((a, i) => taken.slice(i + 1).forEach((b) => expect(hit(a, b)).toBe(false)));
    for (const b of taken) { expect(b.x0).toBeGreaterThanOrEqual(0); expect(b.x1).toBeLessThanOrEqual(W); }
  });
  it('uses the usual place when it is free, and moves only when it is not', () => {
    const spots = themeSpots(300, 200, 100);
    expect(firstFree(spots, [], W, H)).toBe(0);
    expect(firstFree(spots, [{ ...spots[0] }], W, H)).toBe(1);
  });
  it('leaves a label out when nothing near its place is free', () => {
    expect(firstFree(besideSpots(300, 300, 100, 10, false), [{ x0: 0, y0: 0, x1: W, y1: H }], W, H)).toBe(-1);
  });
  it('puts a label on the side that has room', () => {
    const s = besideSpots(560, 300, 150, 10, false);
    expect(s[firstFree(s, [], W, H)].left).toBe(true);
  });
});
