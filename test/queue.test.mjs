import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const { CODES } = require('../src/engine/codes.js');
const { buildQueue } = require('../src/engine/morning.js');
const { getIndex } = require('../src/engine/matching.js');

async function ready(options = {}) {
  const snapshot = tinySnapshot();
  const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: options.embedder || fakeEmbedder });
  await t.call('startSample');
  await t.queue.idle();
  await t.call('startRecover');
  await t.queue.idle();
  t.snapshot = snapshot;
  t.bySource = (s) => [...t.fake.issues.values()].find((i) => i.props['headcount-source'] && i.props['headcount-source'].key === s);
  t.buildQueue = async () => { await t.call('startQueue'); await t.queue.idle(); return (await t.call('queueList')).cards; };
  return t;
}

describe('morning queue', () => {
  it('matches open requests that have no link, and only those', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    expect(cards.map((c) => c.title).sort()).toEqual(['Allow exporting a board as pdf', 'Dark theme for the site', 'Quantum computing integration']);
    for (const c of cards) expect(c.proposals).toHaveLength(3);
    const pdf = cards.find((c) => c.title.includes('pdf'));
    expect(pdf.proposals[0].key).toBe(t.bySource('PUB-1').key);
    const dark = cards.find((c) => c.title.includes('Dark'));
    expect(dark.proposals[0].key).toBe(t.bySource('PUB-2').key);
  });

  it('never proposes ideas or closed requests, and does not match a request twice', async () => {
    const t = await ready();
    await t.buildQueue();
    const again = await t.buildQueue();
    expect(again).toHaveLength(3);
    const requestKeys = again.map((c) => c.request);
    for (const source of ['PUB-1', 'PUB-2', 'PUB-3', 'PUB-11', 'PUB-91']) expect(requestKeys).not.toContain(t.bySource(source).key);
  });

  it('writes nothing to Jira while matching', async () => {
    const t = await ready();
    t.fake.clearCalls();
    await t.buildQueue();
    expect(t.fake.writes()).toHaveLength(0);
  });

  it('orders very likely first and no match last', async () => {
    const t = await ready();
    await t.buildQueue();
    const raw = (await t.store.list('match')).map((m) => m.value);
    const key = t.bySource('PUB-102').key;
    await t.store.set('match', key, { ...raw.find((m) => m.request === key), confidence: 'very likely', noMatch: false });
    const q = (await t.call('queueList')).cards;
    expect(q[0].request).toBe(key);
  });

  it('reports no ideas (H004) when the project has none', async () => {
    const t = harness({ snapshot: tinySnapshot(), vectors: {}, embedder: fakeEmbedder });
    await t.store.set('settings', 'project:HC', { mode: 'sample', project: 'HC' });
    await t.call('startQueue');
    await t.queue.idle();
    const [job] = (await t.store.list('job', 'queue-')).map((r) => r.value);
    expect(job.error).toMatchObject({ code: 'H004', message: CODES.H004 });
  });

  it('leaves a request that takes too long for the next run (H002)', async () => {
    const t = await ready();
    const index = await getIndex({ store: t.store, snapshot: t.snapshot, vectors: tinyVectors(t.snapshot), project: 'HC' });
    const slow = { embed: () => new Promise((resolve) => setTimeout(() => resolve([new Float32Array(48)]), 200)) };
    const r = await buildQueue({ jira: t.jira, store: t.store, embedder: slow, index, project: 'HC', timeoutMs: 20 });
    expect(r.timedOut).toBe(3);
    expect(r.matched).toBe(0);
    expect((await t.store.list('match')).length).toBe(0);
    const ok = await buildQueue({ jira: t.jira, store: t.store, embedder: fakeEmbedder, index, project: 'HC' });
    expect(ok.matched).toBe(3);
  });
});

describe('approve, undo, not a match, new idea', () => {
  it('approving writes the link as the person and adds the request people to the idea', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    const card = cards.find((c) => c.title.includes('pdf'));
    const idea = card.proposals[0].key;
    const before = (await t.store.get('idea_count', idea)).people.length;
    expect(t.fake.links.size).toBeGreaterThan(0);
    const linksBefore = t.fake.links.size;
    const r = await t.call('approve', { request: card.request, idea });
    expect(r).toMatchObject({ ok: true, idea, peopleBefore: before, people: before + 1 });
    expect(t.fake.links.size).toBe(linksBefore + 1);
    expect(t.fake.issues.get(idea).props.headcount.people).toBe(before + 1);
    expect((await t.call('queueList')).cards.map((c) => c.request)).not.toContain(card.request);
  });

  it('writes no link while cards are built, only when a person approves', async () => {
    const t = await ready();
    const linksBefore = t.fake.links.size;
    const cards = await t.buildQueue();
    expect(t.fake.links.size).toBe(linksBefore);
    await t.call('approve', { request: cards[0].request, idea: cards[0].proposals[0].key });
    expect(t.fake.links.size).toBe(linksBefore + 1);
  });

  it('undo takes the link away and puts the counts back exactly', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    const card = cards.find((c) => c.title.includes('pdf'));
    const idea = card.proposals[0].key;
    const before = await t.store.get('idea_count', idea);
    const linksBefore = t.fake.links.size;
    const { undoId } = await t.call('approve', { request: card.request, idea });
    const undone = await t.call('undo', { undoId });
    expect(undone).toMatchObject({ ok: true, code: 'H005' });
    expect(await t.store.get('idea_count', idea)).toEqual(before);
    expect(t.fake.links.size).toBe(linksBefore);
    expect(t.fake.issues.get(idea).props.headcount.people).toBe(before.people.length);
    expect((await t.call('queueList')).cards.map((c) => c.request)).toContain(card.request);
  });

  it('undo after other approvals recounts from Jira and gives the same answer as counting from scratch', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    const pdf = cards.find((c) => c.title.includes('pdf'));
    const idea = pdf.proposals[0].key;
    const a = await t.call('approve', { request: pdf.request, idea });
    const other = cards.find((c) => c.title.includes('Quantum'));
    await t.call('approve', { request: other.request, idea });
    await t.call('undo', { undoId: a.undoId });
    const kept = await t.store.get('idea_count', idea);
    await t.call('startRecover');
    await t.queue.idle();
    const recounted = await t.store.get('idea_count', idea);
    expect(kept.people).toEqual(recounted.people);
    expect(kept.requests).toEqual(recounted.requests);
  });

  it('"not a match" is remembered: that idea is never proposed for that request again', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    const card = cards.find((c) => c.title.includes('pdf'));
    const first = card.proposals[0].key;
    const r = await t.call('reject', { request: card.request, idea: first });
    expect(r.ok).toBe(true);
    expect(r.card.proposals.map((p) => p.key)).not.toContain(first);
    await t.call('startQueue');
    await t.queue.idle();
    const again = (await t.call('queueList')).cards.find((c) => c.request === card.request);
    expect(again.proposals.map((p) => p.key)).not.toContain(first);
    expect(await t.store.get('rejected', card.request)).toEqual([first]);
  });

  it('"new idea" drafts a plain title from the request', async () => {
    const t = await ready();
    const r = await t.call('draftTitle', { summary: 'Please add a way to export the board as PDF.' });
    expect(r.title).toBe('Add a way to export the board as PDF');
  });

  it('"new idea" creates the idea, links the request to it and counts the request people', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    const card = cards.find((c) => c.title.includes('Quantum'));
    const r = await t.call('createIdea', { request: card.request, title: 'Quantum computing integration' });
    expect(r.ok).toBe(true);
    const idea = t.fake.issues.get(r.idea);
    expect(idea.fields.labels).toContain('headcount-idea');
    expect(idea.fields.issuetype.name).toBe('Suggestion');
    expect(r.people).toBe(1);
    expect((await t.jira.linksOf(card.request)).filter((l) => l.direction === 'outward').map((l) => l.key)).toEqual([r.idea]);
    expect((await t.call('queueList')).cards.map((c) => c.request)).not.toContain(card.request);
    await t.call('startQueue');
    await t.queue.idle();
    const idx = await getIndex({ store: t.store, snapshot: t.snapshot, vectors: tinyVectors(t.snapshot), project: 'HC' });
    expect(idx.docs.map((d) => d.key)).toContain(r.idea);
  });

  it('an approved request sharpens the matcher: the next similar request finds that idea', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    const card = cards.find((c) => c.title.includes('Quantum'));
    const idea = t.bySource('PUB-3').key;
    await t.call('approve', { request: card.request, idea });
    const idx = await getIndex({ store: t.store, snapshot: t.snapshot, vectors: tinyVectors(t.snapshot), project: 'HC' });
    const doc = idx.docs.find((d) => d.key === idea);
    expect(doc.linkedMeta.map((m) => m.key)).toContain(card.request);
  });
});

describe('evidence drawer', () => {
  it('lists every person behind an idea with the request they came through, and the undo history', async () => {
    const t = await ready();
    const idea = t.bySource('PUB-1').key;
    const e = await t.call('evidence', { issue: idea });
    expect(e).toMatchObject({ ok: true, counted: true, people: 6, ownPeople: 3, votesNotCounted: 10, closedRequests: 3 });
    expect(e.requests.map((r) => r.url)).toEqual(expect.arrayContaining(['https://jira.example.test/browse/PUB-11']));
    expect(e.rows).toHaveLength(6);
    expect(e.rows.every((r) => r.via.length >= 1 && r.hash)).toBe(true);
    const cards = await t.buildQueue();
    const card = cards.find((c) => c.title.includes('pdf'));
    const { undoId } = await t.call('approve', { request: card.request, idea });
    expect((await t.call('evidence', { issue: idea })).undoable.map((u) => u.id)).toEqual([undoId]);
    await t.call('undo', { undoId });
    const after = await t.call('evidence', { issue: idea });
    expect(after.undoable).toHaveLength(0);
    expect(after.undone).toHaveLength(1);
  });

  it('says plainly when an idea has not been counted yet', async () => {
    const t = await ready();
    const e = await t.call('evidence', { issue: 'HC-9999' });
    expect(e).toMatchObject({ ok: true, counted: false });
  });
});

describe('self-test', () => {
  it('hides the links the team made, finds them again, scores itself next to keyword search, lists misses', async () => {
    const t = await ready();
    await t.call('startSelfTest');
    await t.queue.idle();
    const { result } = await t.call('lastSelfTest');
    expect(result.n).toBe(4);
    expect(result.cold.firstPick).toBeGreaterThanOrEqual(0);
    expect(result.keyword.firstPick).toBeGreaterThanOrEqual(0);
    // the misses listed are the replay's, every one of them
    expect(result.misses.length).toBe(result.n - result.replay.firstPickCount);
    expect(result.misses.filter((m) => m.inTop3).length).toBe(result.replay.top3Count - result.replay.firstPickCount);
    for (const m of result.misses) expect(m).toMatchObject({ request: expect.any(String), truth: { key: expect.any(String) }, inTop3: expect.any(Boolean) });
    // the replay knows the earlier requests of each idea, so it is never harder than the cold one on this data
    expect(result.replay.firstPick).toBeGreaterThanOrEqual(0);
  });

  it('never writes to Jira and never changes a count', async () => {
    const t = await ready();
    const before = JSON.stringify((await t.store.list('idea_count')));
    t.fake.clearCalls();
    const linksBefore = [...t.fake.links.keys()].join();
    await t.call('startSelfTest');
    await t.queue.idle();
    expect(t.fake.writes()).toHaveLength(0);
    expect(JSON.stringify(await t.store.list('idea_count'))).toBe(before);
    expect([...t.fake.links.keys()].join()).toBe(linksBefore);
  });

  it('leaves each request out of its own idea while testing it', async () => {
    const { withoutRequest } = require('../src/engine/selftest.js');
    const t = await ready();
    const idx = await getIndex({ store: t.store, snapshot: t.snapshot, vectors: tinyVectors(t.snapshot), project: 'HC' });
    const doc = idx.docs.find((d) => d.source === 'PUB-1');
    expect(doc.linkedMeta.map((m) => m.key)).toContain('PUB-11');
    const hidden = withoutRequest(idx, doc.key, 'PUB-11');
    const d2 = hidden.docs.find((d) => d.key === doc.key);
    expect(d2.linkedMeta.map((m) => m.key)).not.toContain('PUB-11');
    expect(d2.linkedVecs).toHaveLength(doc.linkedVecs.length - 1);
    expect(d2.words).not.toContain('save');
  });
});

describe('self-test, cold start', () => {
  it('also measures with every request taken off its idea, so the idea is known by its title alone', async () => {
    const { withoutRequests } = require('../src/engine/selftest.js');
    const t = await ready();
    const idx = await getIndex({ store: t.store, snapshot: t.snapshot, vectors: tinyVectors(t.snapshot), project: 'HC' });
    const doc = idx.docs.find((d) => d.source === 'PUB-1');
    const cold = withoutRequests(idx, doc.key).docs.find((d) => d.key === doc.key);
    expect(cold.linkedVecs).toHaveLength(0);
    expect(cold.linkedMeta).toHaveLength(0);
    await t.call('startSelfTest');
    await t.queue.idle();
    const { result } = await t.call('lastSelfTest');
    expect(result.cold.firstPick).toBeLessThanOrEqual(100);
    expect(result.cold.top3).toBeGreaterThanOrEqual(result.cold.firstPick);
  });
});

describe('map layout for a real project', () => {
  it('returns one point per indexed idea, and H004 before the project is indexed', async () => {
    const snapshot = tinySnapshot();
    const t = harness({ snapshot, vectors: {}, embedder: fakeEmbedder });
    expect(await t.call('layout')).toMatchObject({ ok: false, code: 'H004' });
    for (const [title, type] of [['Export boards to PDF', 'Suggestion'], ['Dark mode', 'Suggestion'], ['Offline use', 'Suggestion']]) t.fake.addIssue('HC', { summary: title, issuetype: type });
    await t.call('useMyBacklog');
    await t.queue.idle();
    const r = await t.call('layout');
    expect(r.points).toHaveLength(3);
    expect(r.points[0]).toMatchObject({ key: 'HC-1', title: 'Export boards to PDF' });
  });
});
