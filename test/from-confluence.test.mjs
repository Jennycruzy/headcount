import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const { createEngine } = require('../src/engine/engine.js');
const { createMemoryStore } = require('../src/engine/store.js');

// The agent opened in Confluence runs against that installation's own storage, which is empty, on the same Jira.
let t; let away; let calls;
beforeAll(async () => {
  const snapshot = tinySnapshot();
  t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder });
  await t.call('startSample'); await t.queue.idle();
  await t.call('startRecover'); await t.queue.idle();
  calls = [];
  const engine = createEngine({ jira: t.jira, userJira: t.userJira, store: createMemoryStore(), queue: { push: async (e) => calls.push(e) }, embedder: async () => fakeEmbedder, snapshot, vectors: tinyVectors(snapshot), split: { held: 0, recent: Infinity }, minLinks: 1, minIdeas: 1, now: () => '2026-12-16T12:00:00.000Z' });
  away = (name, payload = {}) => engine.actions[name](payload, { principal: { accountId: 'user-1' } });
});
const home = (name, payload = {}) => t.engine.actions[name](payload, { principal: { accountId: 'user-1' } });
const ideas = async () => (await t.store.list('idea_count')).map((r) => r.value);
const jiraNow = () => JSON.stringify([...t.fake.issues.values()]);

describe('the agent opened in Confluence', () => {
  it('gives the same people, split and requests for every counted idea as it does in Jira', async () => {
    const all = await ideas();
    expect(all.length).toBeGreaterThan(1);
    expect(all.some((r) => r.requests.length > 0)).toBe(true);
    for (const r of all) {
      const { readOnly, note, ...said } = await away('whoIsAsking', { ideaKey: r.idea, project: t.project });
      expect(said).toEqual(await home('whoIsAsking', { ideaKey: r.idea, project: t.project }));
      expect(readOnly).toBe(true);
      expect(note).toContain(`open Headcount in project ${t.project}`);
    }
  });
  it('finds the only counted project when none is named', async () => {
    const [r] = await ideas();
    expect((await away('whoIsAsking', { ideaKey: r.idea })).people).toBe(r.people.length);
  });
  it('names the same ideas with the same people for a request typed in chat', async () => {
    const ask = { requestText: 'colour of the slices in the pie chart', project: t.project };
    const a = await away('whichIdea', ask); const b = await home('whichIdea', ask);
    expect(a.ok).toBe(true);
    expect(a.matches.length).toBeGreaterThan(0);
    expect(a.matches).toEqual(b.matches);
    expect(a.confidence).toBe(b.confidence);
  });
  it('reports the same climbers and people found, and leaves out what it cannot know', async () => {
    const a = await away('demandShift', { project: t.project }); const b = await home('demandShift', { project: t.project });
    expect(a.lastRecover.climbers).toEqual(b.lastRecover.climbers);
    expect(a.lastRecover.peopleFound).toBe(b.lastRecover.peopleFound);
    expect([a.approvedRequests, a.ideasGained, a.stillUnmatched, a.lastRecover.requestsCounted]).toEqual([null, null, null, null]);
  });
  it('lists the same repeat ideas', async () => {
    const a = await away('findRepeatIdeas', { project: t.project }); const b = await home('findRepeatIdeas', { project: t.project });
    expect(a.pairs).toEqual(b.pairs);
  });
  it('changes nothing, even after a yes, and says where to do it', async () => {
    const [r] = await ideas(); const before = jiraNow();
    for (const [name, payload] of [['recoverDemand', {}], ['approveMatch', { requestText: 'a new request', ideaKey: r.idea }], ['mergeIdeas', { keepKey: r.idea, mergeKey: r.idea }], ['draftIdea', { requestKey: r.idea }]]) {
      const out = await away(name, { ...payload, project: t.project, confirm: 'yes' });
      expect(out, name).toMatchObject({ ok: false, code: 'open-in-jira' });
      expect(out.message).toContain('Nothing was changed');
    }
    expect(jiraNow()).toBe(before);
    expect(calls).toEqual([]);
  });
  it('gives only the number when the links on the issue do not add up to it', async () => {
    const r = (await ideas()).find((x) => x.requests.length);
    const issue = t.fake.issues.get(r.idea); const kept = issue.props.headcount;
    issue.props.headcount = { ...kept, people: kept.people + 5 };
    const out = await away('whoIsAsking', { ideaKey: r.idea, project: t.project });
    issue.props.headcount = kept;
    expect(out).toMatchObject({ counted: true, people: kept.people + 5, requests: [] });
    expect(out.note).toContain('Headcount section');
  });
  it('says so when the idea, the project or the key is not one it can read', async () => {
    expect(await away('whoIsAsking', { ideaKey: 'nonsense"', project: t.project })).toMatchObject({ ok: false, code: 'unknown-idea' });
    expect(await away('whoIsAsking', { ideaKey: 'A-1', project: 'NO" OR project = "X' })).toMatchObject({ ok: false, code: 'unread-project' });
  });
});
