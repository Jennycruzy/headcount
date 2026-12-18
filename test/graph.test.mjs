import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createGraph, buildObjects, commentText, parseComment, NOT_CONNECTED, BATCH } = require('../src/engine/graph.js');
const { toIssue } = require('../src/engine/counting.js');
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');

function fakes({ connected = true, setObjects } = {}) {
  const kv = new Map(connected ? [['connectionId', 'conn-1']] : []);
  const calls = [];
  const graph = { setObjects: setObjects || (async (arg) => { calls.push(arg); return { success: true, results: { accepted: arg.objects.map((o) => o.id), rejected: [] } }; }) };
  const g = createGraph({ graph, kv: { get: async (k) => kv.get(k), set: async (k, v) => kv.set(k, v), delete: async (k) => kv.delete(k) }, now: () => '2026-12-16T12:00:00.000Z' });
  return { g, kv, calls };
}
const item = (idea, n = 2) => ({ idea, title: `Idea ${idea}`, people: 5, requests: Array.from({ length: n }, (_, i) => ({ key: `${idea}-R${i}`, title: `Request ${i}`, url: null, people: 1 })) });

describe('graph payloads', () => {
  const objs = buildObjects([item('HC-1', 2)], '2026-12-16T12:00:00.000Z', 7);
  it('makes one conversation per idea and one message per counted request, conversation first', () => {
    expect(objs.map((o) => Object.keys(o).find((k) => k.startsWith('atlassian:')))).toEqual(['atlassian:conversation', 'atlassian:message', 'atlassian:message']);
  });
  it('uses the shape that worked on a real site: schema 2.0, everyone can read, tied to the Jira issues', () => {
    for (const o of objs) {
      expect(o).toMatchObject({ schemaVersion: '2.0', updateSequenceNumber: 7, permissions: [{ accessControls: [{ principals: [{ type: 'EVERYONE' }] }] }] });
      expect(o.associations.set[0]).toMatchObject({ associationType: 'issueIdOrKeys' });
      expect(o.url).toMatch(/^https:\/\//);
    }
    expect(objs[0].associations.set[0].values).toEqual(['HC-1']);
    expect(objs[1].associations.set[0].values).toEqual(['HC-1', 'HC-1-R0']);
  });
  it('puts each message inside its idea\'s conversation, and never lists a person', () => {
    expect(objs[1].containerKey).toEqual({ type: 'atlassian:conversation', value: { entityId: objs[0].id } });
    expect(JSON.stringify(objs)).not.toMatch(/accountId|reporter/);
    expect(objs[0].description).toBe('HC-1 Idea HC-1: 5 people ask for it, as counted by Headcount.');
  });
  it('names the request and its title in the message text, because Rovo Search shows only the text', () => {
    expect(objs[1].description).toBe('HC-1-R0 Request 0: counted toward HC-1 by Headcount, 1 person.');
    const many = buildObjects([{ idea: 'HD-33', title: 'Color code is not consistent', people: 44, requests: [{ key: 'HD-170', title: 'Pie Chart color code is inconsistent', people: 44 }] }], 'now', 1);
    expect(many[1].description).toBe('HD-170 Pie Chart color code is inconsistent: counted toward HD-33 by Headcount, 44 people.');
    const untitled = buildObjects([{ idea: 'HD-33', title: null, people: 2, requests: [{ key: 'HD-9', title: null, people: 2 }] }], 'now', 1);
    expect(untitled[1].description).toBe('HD-9: counted toward HD-33 by Headcount, 2 people.');
  });
  it('is stable: the same count gives the same object ids, so a second write replaces the first', () => {
    expect(buildObjects([item('HC-1', 2)], 'x', 9).map((o) => o.id)).toEqual(objs.map((o) => o.id));
  });
});

describe('the note left on a request, and reading it back', () => {
  const text = commentText({ idea: 'HC-12', title: 'Export boards (pdf)', people: 3 });
  it('reads back the idea, the title and the count from the visible text', () => {
    expect(parseComment(text)).toEqual({ idea: 'HC-12', title: 'Export boards pdf', people: 3 });
    expect(parseComment({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })).toMatchObject({ idea: 'HC-12', people: 3 });
    expect(parseComment(commentText({ idea: 'HC-12', title: 'x', people: 1 }))).toMatchObject({ people: 1 });
  });
  it('ignores every other comment', () => {
    expect(parseComment('Looks good to me')).toBeNull();
    expect(parseComment(null)).toBeNull();
    expect(parseComment('Headcount counted this request toward lowercase-1 (x): 2 people ask for it now.')).toBeNull();
  });
  it('is not counted as a person asking: the approver who left it did not make the request', () => {
    const raw = { key: 'HC-9', fields: { summary: 's', labels: [], issuetype: { name: 'Task' }, status: { statusCategory: { key: 'new' } }, reporter: { accountId: 'asker', accountType: 'atlassian' },
      comment: { comments: [{ author: { accountId: 'approver', accountType: 'atlassian' }, body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }, { author: { accountId: 'colleague', accountType: 'atlassian' }, body: 'same here' }] } } };
    expect(toIssue(raw).people.sort()).toEqual(['asker', 'colleague']);
  });
});

describe('publishing', () => {
  it('says plainly when the connector is not connected, and writes nothing', async () => {
    const { g, calls } = fakes({ connected: false });
    expect(await g.publish([item('HC-1')])).toEqual(NOT_CONNECTED);
    expect(NOT_CONNECTED.message).toMatch(/Connected apps/);
    expect(calls).toHaveLength(0);
  });
  it('keeps the connection id when an admin connects, and forgets it when they remove it', async () => {
    const { g, kv } = fakes({ connected: false });
    await g.onConnectionChange({ action: 'CREATED', connectionId: 'abc' });
    expect(kv.get('connectionId')).toBe('abc');
    expect(await g.connected()).toBe(true);
    await g.onConnectionChange({ action: 'DELETED', connectionId: 'abc' });
    expect(await g.connected()).toBe(false);
  });
  it('sends the objects in batches, conversations before their messages', async () => {
    const { g, calls } = fakes();
    const r = await g.publish(Array.from({ length: 30 }, (_, i) => item(`HC-${i + 1}`, 3)));
    expect(r).toMatchObject({ ok: true, written: 120, total: 120 });
    expect(calls.length).toBe(Math.ceil(120 / BATCH));
    expect(calls.every((c) => c.connectionId === 'conn-1' && c.objects.length <= BATCH)).toBe(true);
    expect(calls[0].objects[0]['atlassian:conversation']).toBeTruthy();
  });
  it('stops at the deadline and says how far it got', async () => {
    const { g, calls } = fakes();
    const r = await g.publish([item('HC-1', 120)], { deadline: Date.now() - 1 });
    expect(r).toMatchObject({ ok: true, partial: true, written: 0 });
    expect(calls).toHaveLength(0);
  });
  it('never throws: a refused or failing graph comes back as a sentence', async () => {
    const refused = fakes({ setObjects: async () => ({ success: false, error: 'nope' }) });
    expect(await refused.g.publish([item('HC-1')])).toMatchObject({ ok: false, code: 'graph-refused' });
    const down = fakes({ setObjects: async () => { throw new Error('socket'); } });
    expect(await down.g.publish([item('HC-1')])).toMatchObject({ ok: false, code: 'graph-failed', message: expect.stringContaining('Counts are kept') });
  });
  it('counts rejected objects out of the written total', async () => {
    const { g } = fakes({ setObjects: async (a) => ({ success: true, results: { rejected: [{ id: a.objects[0].id }] } }) });
    expect(await g.publish([item('HC-1', 1)])).toMatchObject({ ok: true, written: 1, total: 2 });
  });
});

describe('the Jira comment trigger', () => {
  const text = commentText({ idea: 'HC-5', title: 'Dark mode', people: 4 });
  it('writes the idea and the request when the comment is Headcount\'s note', async () => {
    const { g, calls } = fakes();
    const r = await g.fromComment({ issue: { key: 'HC-40' }, comment: { id: '1', body: text } });
    expect(r).toMatchObject({ handled: true, ok: true, idea: 'HC-5' });
    expect(calls[0].objects.map((o) => o.id)).toEqual(['hc-idea-HC-5', 'hc-req-HC-5-HC-40']);
  });
  it('reads the comment itself when the event does not carry its text', async () => {
    const { g, calls } = fakes();
    const r = await g.fromComment({ issue: { key: 'HC-40' }, comment: { id: '1' } }, async () => text);
    expect(r.handled).toBe(true);
    expect(calls).toHaveLength(1);
  });
  it('does nothing for other comments, and for events without an issue', async () => {
    const { g, calls } = fakes();
    expect(await g.fromComment({ issue: { key: 'HC-40' }, comment: { id: '1', body: 'hello' } }, async () => 'hello')).toEqual({ handled: false });
    expect(await g.fromComment({})).toEqual({ handled: false });
    expect(calls).toHaveLength(0);
  });
  it('says it was not connected rather than failing', async () => {
    const { g } = fakes({ connected: false });
    expect(await g.fromComment({ issue: { key: 'HC-40' }, comment: { id: '1', body: text } })).toMatchObject({ handled: true, ok: false, code: 'not-connected' });
  });
});

describe('graph writes from the engine', () => {
  async function ready() {
    const snapshot = tinySnapshot();
    const { g, calls } = fakes();
    const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder, graph: g });
    await t.call('startSample'); await t.queue.idle();
    return { t, calls };
  }
  it('publishes every counted idea and request when Recover runs, and reports it in the job', async () => {
    const { t, calls } = await ready();
    await t.call('startRecover'); await t.queue.idle();
    const jobs = (await t.store.list('job')).map((j) => j.value).filter((j) => j.kind === 'recover');
    expect(jobs[0].result.graph).toMatchObject({ ok: true, partial: false });
    const ids = calls.flatMap((c) => c.objects.map((o) => o.id));
    expect(ids.filter((i) => i.startsWith('hc-idea-')).length).toBe((await t.call('counts')).ideas.length);
    expect(ids.some((i) => i.startsWith('hc-req-'))).toBe(true);
  });
  it('a graph that is not connected does not stop Recover or change a count', async () => {
    const snapshot = tinySnapshot();
    const { g } = fakes({ connected: false });
    const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder, graph: g });
    await t.call('startSample'); await t.queue.idle();
    await t.call('startRecover'); await t.queue.idle();
    const jobs = (await t.store.list('job')).map((j) => j.value).filter((j) => j.kind === 'recover');
    expect(jobs[0]).toMatchObject({ state: 'done' });
    expect(jobs[0].result.graph).toMatchObject({ ok: false, code: 'not-connected' });
    expect((await t.call('counts')).ideas.length).toBeGreaterThan(0);
  });
  it('publishes the idea and the approved request when a person approves from the queue', async () => {
    const { t, calls } = await ready();
    await t.call('startRecover'); await t.queue.idle();
    await t.call('startQueue'); await t.queue.idle();
    const card = (await t.call('queueList')).cards[0];
    calls.length = 0;
    const out = await t.call('approve', { request: card.request, idea: card.proposals[0].key });
    expect(out.ok).toBe(true);
    expect(out.graph).toMatchObject({ ok: true, via: 'direct' });
    const ids = calls.flatMap((c) => c.objects.map((o) => o.id));
    expect(ids).toEqual([`hc-idea-${card.proposals[0].key}`, `hc-req-${card.proposals[0].key}-${card.request}`]);
  });
});
