// Where the words on the Map go, so that no two pieces of text sit on each other.
export type Box = { x0: number; y0: number; x1: number; y1: number };
export const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** The first spot that is inside the map and clear of everything placed so far; it is then taken. -1 when none is free. */
export function firstFree(spots: Box[], taken: Box[], w: number, h: number): number {
  const at = spots.findIndex((b) => b.x0 >= 2 && b.x1 <= w - 2 && b.y0 >= 0 && b.y1 <= h && !taken.some((t) => hit(t, b)));
  if (at >= 0) taken.push(spots[at]);
  return at;
}

const LINE = 16;
/** A theme label centred on x, standing on `bottom`; it may move a line or two down, or up, to find room. */
export const themeSpots = (x: number, bottom: number, w: number): Box[] => [0, 1, 2, 3, 4, -1].map((n) => ({ x0: x - w / 2 - 3, x1: x + w / 2 + 3, y0: bottom - 15 + n * LINE, y1: bottom + 1 + n * LINE }));
/** A label beside a lamp: right or left of it, level with it first, then a little below or above. */
export const besideSpots = (x: number, y: number, w: number, gap: number, leftFirst: boolean): (Box & { left: boolean; dy: number })[] =>
  [0, 20, -20, 36, -36].flatMap((dy) => (leftFirst ? [true, false] : [false, true]).map((left) => ({ left, dy, x0: left ? x - gap - w : x + gap, x1: left ? x - gap : x + gap + w, y0: y + dy - 9, y1: y + dy + 9 })));
