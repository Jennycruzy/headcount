import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { harness } = require('./helpers/harness.js');
const { chunkGraph, planSample } = require('../src/engine/sampleload.js');

const read = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const snapshot = read('app/sample/snapshot.json');
const vectors = read('app/sample/vectors.json');
const stub = { embed: async (x) => x.map(() => new Float32Array(384)) };
const make = (extra = {}) => harness({ split: {}, snapshot, vectors, embedder: stub, jiraOptions: { issueTypes: ['Task', 'Bug', 'Subtask'], ...extra } });

describe('the sample load is fast and safe', () => {
  it('starts every chunk that links to nothing at once, and each link step when its parents exist', async () => {
    const t = make();
    await t.call('startSample');
    const first = t.pushed[0].events;
    const g = chunkGraph(planSample(t.engine.sample.snapshot));
    const roots = g.nodes.filter((n) => g.deps.get(n.id).size === 0);
    expect(first).toHaveLength(roots.length);
    expect(first.every((e) => e.body.stage === 'create')).toBe(true);
    expect(roots.length).toBeGreaterThanOrEqual(25); // ideas, requests and incoming are created in parallel
    await t.queue.idle();
    expect((await t.call('loadStatus')).state).toBe('done');
    // every link step ran after the create steps of its parents
    for (const n of g.nodes.filter((x) => x.stage === 'link')) for (const d of g.deps.get(n.id)) expect(d.endsWith(':create')).toBe(true);
  });

  it('makes about half the Jira calls it used to, and searches nothing on a fresh project', async () => {
    const t = make();
    await t.call('startSample');
    await t.queue.idle();
    const searches = t.fake.calls.filter((c) => c.path === '/rest/api/3/search/jql').length;
    expect(searches).toBe(1); // the one look for sample issues that may already be there
    expect(t.fake.calls.length).toBeLessThan(2400); // 4,938 before
    expect(t.fake.issues.size).toBe(t.engine.sample.total);
  });

  it('writes no second copy when the load is started again, even after the app storage was cleared', async () => {
    const t = make();
    await t.call('startSample');
    await t.queue.idle();
    const issues = t.fake.issues.size; const links = t.fake.links.size;
    t.fake.clearCalls();
    await t.call('startSample');
    await t.queue.idle();
    expect(t.fake.issues.size).toBe(issues);
    expect(t.fake.links.size).toBe(links);
    expect(t.fake.writes().filter((c) => c.path === '/rest/api/3/issue/bulk')).toHaveLength(0);
    // clear the app's storage, keep the issues
    for (const k of [...t.store.data.keys()]) t.store.data.delete(k);
    await t.call('startSample');
    await t.queue.idle();
    expect(t.fake.issues.size).toBe(issues);
    expect(t.fake.links.size).toBe(links);
    expect((await t.call('loadStatus')).state).toBe('done');
  });

  it('loads on a site that reads a new link the other way round, with the right direction on every link', async () => {
    const t = make({ flip: true });
    await t.call('startSample');
    await t.queue.idle();
    expect((await t.call('loadStatus'))).toMatchObject({ state: 'done', errorCount: 0 });
    const plan = planSample(t.engine.sample.snapshot);
    const keyOf = new Map((await t.store.list('sample_map')).map((e) => [e.id, e.value.jira]));
    const have = new Set([...t.fake.links.values()].map((l) => `${l.from}>${l.to}`));
    const wrong = [];
    for (const items of Object.values(plan)) for (const item of items) for (const parent of item.parents) if (!have.has(`${keyOf.get(item.source)}>${keyOf.get(parent)}`)) wrong.push(`${item.source}>${parent}`);
    expect(wrong).toEqual([]);
    expect(have.size).toBe(t.fake.links.size);
  });

  it('survives a chunk that is delivered twice', async () => {
    const t = make();
    await t.call('startSample');
    const first = t.pushed[0].events[0];
    await t.queue.push(first); // the same step again, as an at-least-once queue may do
    await t.queue.idle();
    expect(t.fake.issues.size).toBe(t.engine.sample.total);
    expect(new Set([...t.fake.issues.values()].map((i) => i.fields.summary + (i.props['headcount-source'] || {}).key)).size).toBe(t.fake.issues.size);
  });
});
