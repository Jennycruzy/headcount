import { describe, it, expect } from 'vitest';
import { walkRequests } from '../scripts/lib/chains.mjs';

const row = (key, resolution, dupOf = []) => ({
  key, resolution, links: dupOf.map((k) => ({ type: 'Duplicate', direction: 'inward', key: k })),
});
const rowsOf = (list) => new Map(list.map((r) => [r.key, r]));
const noLoad = async () => {};

describe('walkRequests', () => {
  it('finds requests closed directly against the idea', async () => {
    const rows = rowsOf([row('I-1', null, ['R-1', 'R-2']), row('R-1', 'Duplicate'), row('R-2', 'Duplicate')]);
    const out = await walkRequests('I-1', rows, noLoad);
    expect(out.map((r) => r.key).sort()).toEqual(['R-1', 'R-2']);
    expect(out.every((r) => r.depth === 1 && r.parent === 'I-1')).toBe(true);
  });

  it('follows a chain through closed requests', async () => {
    const rows = rowsOf([row('I-1', null, ['R-1']), row('R-1', 'Duplicate', ['R-2']), row('R-2', 'Duplicate', ['R-3']), row('R-3', 'Duplicate')]);
    const out = await walkRequests('I-1', rows, noLoad);
    expect(out.map((r) => [r.key, r.depth, r.parent])).toEqual([['R-1', 1, 'I-1'], ['R-2', 2, 'R-1'], ['R-3', 3, 'R-2']]);
  });

  it('ends when a chain loops back and counts each request once', async () => {
    const rows = rowsOf([row('I-1', null, ['R-1']), row('R-1', 'Duplicate', ['R-2']), row('R-2', 'Duplicate', ['R-1', 'I-1'])]);
    const out = await walkRequests('I-1', rows, noLoad);
    expect(out.map((r) => r.key).sort()).toEqual(['R-1', 'R-2']);
  });

  it('counts a request reached by two paths once', async () => {
    const rows = rowsOf([row('I-1', null, ['R-1', 'R-2']), row('R-1', 'Duplicate', ['R-3']), row('R-2', 'Duplicate', ['R-3']), row('R-3', 'Duplicate')]);
    const out = await walkRequests('I-1', rows, noLoad);
    expect(out.filter((r) => r.key === 'R-3')).toHaveLength(1);
  });

  it('skips linked issues that were not closed as duplicates, and what hangs below them', async () => {
    const rows = rowsOf([row('I-1', null, ['R-1']), row('R-1', 'Fixed', ['R-2']), row('R-2', 'Duplicate')]);
    const out = await walkRequests('I-1', rows, noLoad);
    expect(out).toEqual([]);
  });

  it('asks the loader for issues it does not have yet', async () => {
    const rows = rowsOf([row('I-1', null, ['R-1'])]);
    const asked = [];
    const out = await walkRequests('I-1', rows, async (keys) => { asked.push(...keys); keys.forEach((k) => rows.set(k, row(k, 'Duplicate'))); });
    expect(asked).toEqual(['R-1']);
    expect(out).toHaveLength(1);
  });
});
