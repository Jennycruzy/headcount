import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { reportPersonalData, storedAccounts, isAccountId, ERASED } = require('../src/engine/privacy.js');
const { createMemoryStore } = require('../src/engine/store.js');

const A = '712020:aaaa-1'; const B = '712020:bbbb-2'; const C = '557058:cccc-3'; const HASH = '6f4c3c5f4bb0';
const now = () => '2026-12-19T00:00:00.000Z';
const record = (idea, people, updated) => ({ idea, people: [...people].sort(), ownPeople: 1, votes: 3, requests: ['HD-9'], updated });

async function filled() {
  const store = createMemoryStore();
  const before = record('HD-1', [A], '2026-12-01T00:00:00.000Z');
  const after = record('HD-1', [A, B, HASH], '2026-12-10T00:00:00.000Z');
  await store.set('idea_count', 'HD-1', after);
  await store.set('idea_count', 'HD-2', record('HD-2', [B], '2026-12-12T00:00:00.000Z'));
  await store.set('undo', 'u1', { id: 'u1', idea: 'HD-1', request: 'HD-9', before, after, by: C, at: '2026-12-10T00:00:00.000Z' });
  await store.set('merge_undo', 'm1', { id: 'm1', by: C, at: '2026-12-11T00:00:00.000Z', before: { keep: before, other: record('HD-3', [B], now()) }, after });
  await store.set('match', 'HD-9', { request: 'HD-9', title: `asked by ${B}`, people: 2, by: C, decidedAt: '2026-12-10T00:00:00.000Z' });
  await store.set('settings', 'load:HD', { run: 'r', by: 'unknown', startedAt: now() });
  return store;
}

describe('personal data', () => {
  it('reports each stored account once, with the latest time it was read', async () => {
    const accounts = await storedAccounts(await filled(), now);
    expect(accounts.map((a) => a.accountId)).toEqual([C, A, B].sort());
    expect(accounts.find((a) => a.accountId === A).updatedAt).toBe('2026-12-11T00:00:00.000Z');
    expect(accounts.find((a) => a.accountId === B).updatedAt).toBe('2026-12-12T00:00:00.000Z');
  });
  it('never reports the hashed people of the public sample or the app itself', () => {
    expect([HASH, 'unknown', 'rovo', '', null, 4, `${ERASED}ab`].map(isAccountId)).toEqual(Array(7).fill(false));
    expect(isAccountId(A)).toBe(true);
  });
  it('erases a closed account everywhere and keeps every count the same', async () => {
    const store = await filled();
    const out = await reportPersonalData({ store, now, report: async () => [{ accountId: B, status: 'closed' }, { accountId: A, status: 'updated' }] });
    expect(out).toEqual({ reported: 3, erased: 1, records: 4 });
    const left = [...store.data.entries()].filter(([k]) => !k.startsWith('match:')).map(([, v]) => v).join('\n');
    expect(left).not.toContain(B);
    expect(left).toContain(A);
    expect((await store.get('idea_count', 'HD-1')).people).toHaveLength(3);
    expect((await store.get('idea_count', 'HD-2')).people[0].startsWith(ERASED)).toBe(true);
  });
  it('keeps one person one person after erasing, and undo still sees an unchanged count', async () => {
    const store = await filled();
    await reportPersonalData({ store, now, report: async () => [{ accountId: B, status: 'closed' }] });
    const one = await store.get('idea_count', 'HD-1'); const two = await store.get('idea_count', 'HD-2');
    expect(one.people).toContain(two.people[0]);
    expect(JSON.stringify((await store.get('undo', 'u1')).after)).toBe(JSON.stringify(one));
  });
  it('does not write when nobody closed an account, and does not call Atlassian with nothing to report', async () => {
    const store = await filled(); const was = JSON.stringify([...store.data]);
    expect(await reportPersonalData({ store, now, report: async () => [] })).toEqual({ reported: 3, erased: 0, records: 0 });
    expect(JSON.stringify([...store.data])).toBe(was);
    let called = 0;
    expect(await reportPersonalData({ store: createMemoryStore(), now, report: async () => { called += 1; return []; } })).toEqual({ reported: 0, erased: 0, records: 0 });
    expect(called).toBe(0);
  });
  it('a failed report erases nothing', async () => {
    const store = await filled(); const was = JSON.stringify([...store.data]);
    await expect(reportPersonalData({ store, now, report: async () => { throw new Error('503'); } })).rejects.toThrow('503');
    expect(JSON.stringify([...store.data])).toBe(was);
  });
});
