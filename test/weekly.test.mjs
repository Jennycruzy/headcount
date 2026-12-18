import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { climber } = require('../src/engine/demand.js');
const { weekOf, pageLines, toStorage, writeWeekly, createConfluence } = require('../src/engine/weekly.js');
const { createMemoryStore } = require('../src/engine/store.js');
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');

const shift = { ideasGained: [{ idea: 'HC-1', title: 'Export <boards>', requests: 2, peopleNow: 9 }], lastRecover: { requestsAdded: 4, peopleAdded: 1, climbers: [climber({ idea: 'HC-2', from: 9, to: 3, peopleNow: 12, added: 5 }, 'Dark mode')] }, stillUnmatched: 3 };
const repeats = { pairs: [{ a: { key: 'HC-1', title: 'A' }, b: { key: 'HC-7', title: 'B' } }] };

function fakeConfluence({ spaces = { PROD: '77' }, fail = false } = {}) {
  const pages = [];
  return { pages, spaceId: async (k) => { if (fail) throw new Error('Confluence answered 403'); return spaces[k] || null; }, createPage: async (p) => { if (fail) throw new Error('Confluence answered 403'); pages.push(p); return { id: String(100 + pages.length) }; } };
}

describe('weeks', () => {
  it('names the ISO week and its Monday', () => {
    expect(weekOf(new Date('2026-12-16T12:00:00Z'))).toEqual({ id: '2026-W51', monday: '2026-12-14' });
    expect(weekOf(new Date('2026-12-14T00:00:00Z')).id).toBe('2026-W51');
    expect(weekOf(new Date('2026-12-20T23:00:00Z')).id).toBe('2026-W51');
    expect(weekOf(new Date('2027-01-01T00:00:00Z'))).toEqual({ id: '2026-W53', monday: '2026-12-28' });
  });
});

describe('the page text', () => {
  const lines = pageLines({ shift, repeats, project: 'HC', week: { id: '2026-W51', monday: '2026-12-14' } });
  it('has the four parts, in plain words, from the numbers it was given', () => {
    const text = JSON.stringify(lines);
    for (const part of ['Ideas that gained the most people', 'Repeat ideas found', 'Requests still unmatched']) expect(text).toContain(part);
    expect(text).toContain('HC-1 Export <boards>: 2 requests approved, 9 people ask for it now');
    expect(text).toContain('HC-2 Dark mode: now asked by 12 people, up from place 9 to place 3; this Recover found 5 of them.');
    expect(text).toContain('3 requests wait in the morning queue.');
    expect(text).toContain('HC-1 A and HC-7 B');
  });
  it('says so when nothing moved, and when the queue is empty', () => {
    const quiet = JSON.stringify(pageLines({ shift: { ideasGained: [], lastRecover: null, stillUnmatched: 0 }, repeats: { pairs: [] }, project: 'HC', week: { id: 'w', monday: '2026-12-14' } }));
    expect(quiet).toContain('No request was approved onto an idea this week.');
    expect(quiet).toContain('No two open ideas read almost the same.');
    expect(quiet).toContain('The morning queue is empty.');
  });
  it('is Confluence storage text with every character escaped', () => {
    const html = toStorage(lines);
    expect(html).toContain('<h2>Ideas that gained the most people</h2>');
    expect(html).toContain('Export &lt;boards&gt;');
    expect(html).not.toContain('<boards>');
    expect(html.match(/<ul>/g)).toHaveLength(3);
  });
});

describe('writing the page', () => {
  const build = async () => ({ shift, repeats });
  const now = () => '2026-12-16T12:00:00.000Z';
  it('asks for a space first', async () => {
    expect(await writeWeekly({ confluence: fakeConfluence(), store: createMemoryStore(), project: 'HC', space: '', build, now })).toMatchObject({ ok: false, code: 'no-space', message: expect.stringContaining('Settings') });
  });
  it('writes one page in the chosen space and remembers it', async () => {
    const confluence = fakeConfluence(); const store = createMemoryStore();
    const r = await writeWeekly({ confluence, store, project: 'HC', space: 'PROD', build, now });
    expect(r).toMatchObject({ ok: true, week: '2026-W51', pageId: '101', ideasMoved: 1 });
    expect(confluence.pages[0]).toMatchObject({ spaceId: '77', title: 'Demand this week in HC, week of 2026-12-14' });
    expect(await store.get('weekly_page', 'HC:2026-W51')).toMatchObject({ state: 'written', pageId: '101', space: 'PROD' });
  });
  it('writes a week only once, however often it runs', async () => {
    const confluence = fakeConfluence(); const store = createMemoryStore();
    await writeWeekly({ confluence, store, project: 'HC', space: 'PROD', build, now });
    const again = await writeWeekly({ confluence, store, project: 'HC', space: 'PROD', build, now });
    expect(again).toMatchObject({ ok: true, already: true, pageId: '101' });
    expect(confluence.pages).toHaveLength(1);
    expect(await writeWeekly({ confluence, store, project: 'HC', space: 'PROD', build, now: () => '2026-12-23T12:00:00.000Z' })).toMatchObject({ week: '2026-W52' });
    expect(confluence.pages).toHaveLength(2);
  });
  it('says when the space key does not exist', async () => {
    expect(await writeWeekly({ confluence: fakeConfluence(), store: createMemoryStore(), project: 'HC', space: 'NOPE', build, now })).toMatchObject({ ok: false, code: 'unknown-space', message: expect.stringContaining('NOPE') });
  });
  it('says plainly when Confluence refuses, keeps the failure, and writes the page when it works later', async () => {
    const store = createMemoryStore();
    const r = await writeWeekly({ confluence: fakeConfluence({ fail: true }), store, project: 'HC', space: 'PROD', build, now });
    expect(r).toMatchObject({ ok: false, code: 'confluence-unavailable', message: expect.stringContaining('installed in Confluence') });
    expect(await store.get('weekly_page', 'HC:2026-W51')).toMatchObject({ state: 'failed' });
    const retry = await writeWeekly({ confluence: fakeConfluence(), store, project: 'HC', space: 'PROD', build, now });
    expect(retry).toMatchObject({ ok: true, pageId: '101' });
  });
});

describe('the Confluence calls', () => {
  const route = (s, ...v) => s.reduce((a, p, i) => a + p + (v[i] !== undefined ? v[i] : ''), '');
  it('looks the space up by key, then creates a current page in storage format', async () => {
    const calls = [];
    const request = async (path, init) => { calls.push([path, init]); return path.startsWith('/wiki/api/v2/spaces') ? { ok: true, text: async () => JSON.stringify({ results: [{ id: '55' }] }) } : { ok: true, text: async () => JSON.stringify({ id: '900' }) }; };
    const c = createConfluence(request, route);
    expect(await c.spaceId('PROD')).toBe('55');
    expect(await c.createPage({ spaceId: '55', title: 'T', html: '<p>x</p>' })).toEqual({ id: '900' });
    expect(calls[0][0]).toBe('/wiki/api/v2/spaces?keys=PROD');
    expect(JSON.parse(calls[1][1].body)).toEqual({ spaceId: '55', status: 'current', title: 'T', body: { representation: 'storage', value: '<p>x</p>' } });
  });
  it('throws with the status when Confluence answers an error', async () => {
    const c = createConfluence(async () => ({ ok: false, status: 403, text: async () => '' }), route);
    await expect(c.spaceId('PROD')).rejects.toThrow('403');
  });
});

describe('settings and the page through the engine', () => {
  async function ready(confluence) {
    const snapshot = tinySnapshot();
    const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder, confluence });
    await t.call('startSample'); await t.queue.idle();
    await t.call('startRecover'); await t.queue.idle();
    return t;
  }
  it('keeps the chosen space and shows the last page, and refuses a key that cannot be a space', async () => {
    const t = await ready(fakeConfluence());
    expect(await t.call('getSettings')).toMatchObject({ ok: true, project: 'HC', weeklySpace: '', lastWeekly: null, graphConnected: false });
    expect(await t.call('saveSettings', { weeklySpace: 'PROD' })).toMatchObject({ ok: true, weeklySpace: 'PROD' });
    expect(await t.call('saveSettings', { weeklySpace: 'bad key!' })).toMatchObject({ ok: false, code: 'bad-space' });
    expect((await t.call('getSettings')).weeklySpace).toBe('PROD');
    expect(await t.call('saveSettings', { weeklySpace: '' })).toMatchObject({ ok: true, weeklySpace: '' });
  });
  it('the settings survive choosing the sample or a backlog again', async () => {
    const t = await ready(fakeConfluence());
    await t.call('saveSettings', { weeklySpace: 'PROD' });
    await t.call('startSample'); await t.queue.idle();
    expect((await t.call('getSettings')).weeklySpace).toBe('PROD');
  });
  it('writes the page from the real counts when the button is pressed, and says the second press found it', async () => {
    const confluence = fakeConfluence();
    const t = await ready(confluence);
    expect(await t.call('writeWeekly')).toMatchObject({ ok: false, code: 'no-space' });
    await t.call('saveSettings', { weeklySpace: 'PROD' });
    const r = await t.call('writeWeekly');
    expect(r).toMatchObject({ ok: true, title: expect.stringContaining('Demand this week in HC') });
    expect(confluence.pages[0].html).toContain('Requests still unmatched');
    expect(await t.call('writeWeekly')).toMatchObject({ ok: true, already: true });
    expect((await t.call('getSettings')).lastWeekly).toMatchObject({ state: 'written', space: 'PROD' });
  });
  it('the scheduled run writes a page for every project that has a space, and skips the rest', async () => {
    const confluence = fakeConfluence();
    const t = await ready(confluence);
    expect(await t.engine.runWeekly()).toEqual([]);
    await t.call('saveSettings', { weeklySpace: 'PROD' });
    const out = await t.engine.runWeekly();
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ project: 'HC', ok: true });
  });
  it('says so in a sentence when the app is not installed in Confluence', async () => {
    const t = await ready(undefined);
    await t.call('saveSettings', { weeklySpace: 'PROD' });
    expect(await t.call('writeWeekly')).toMatchObject({ ok: false, code: 'confluence-unavailable' });
  });
});
