import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const S = require('./helpers/shapes.js');
const { keywordRank } = require('../src/matcher/matcher.js');
const { buildBacklog } = await import('../scripts/lib/real-backlog.mjs');

/** How many requests that say something have their own idea in the top 3 of a plain keyword search over the idea text. */
function labelsAreTrue(backlog) {
  const texts = backlog.ideas.map((i) => `${i.summary} ${i.description}`);
  const told = backlog.requests.filter((r) => !r.vague);
  const hit = told.filter((r) => keywordRank(texts, r.summary).slice(0, 3).includes(r.idea)).length;
  return hit / told.length;
}

describe('the real-project backlog the generator writes', () => {
  const backlog = buildBacklog();
  it('has about 40 ideas and 120 requests, each written once, and the same seed gives the same backlog', () => {
    expect(backlog.ideas).toHaveLength(39);
    expect(backlog.requests).toHaveLength(120);
    expect(new Set(backlog.ideas.map((i) => i.summary)).size).toBe(39);
    expect(new Set(backlog.requests.map((r) => r.summary)).size).toBe(120);
    expect(buildBacklog()).toEqual(backlog);
    expect(buildBacklog({ seed: 7 }).requests.map((r) => r.summary)).not.toEqual(backlog.requests.map((r) => r.summary));
  });
  it('writes each request from its own idea: a plain keyword search over the idea text finds the linked idea for most requests that say something (paraphrases it cannot know are left out on purpose)', () => {
    expect(labelsAreTrue(backlog)).toBeGreaterThanOrEqual(0.7);
  });
  it('would notice a backlog whose links are noise (the way the first generator linked a request to a random idea of the same area)', () => {
    const shuffled = { ...backlog, requests: backlog.requests.map((r, n) => ({ ...r, idea: (r.idea + 1 + (n % 3)) % backlog.ideas.length })) };
    expect(labelsAreTrue(shuffled)).toBeLessThan(0.3);
  });
  it('has variety: different openers, a spread of requests per idea, a few vague ones, bugs and stories, open and closed', () => {
    const per = new Map();
    for (const r of backlog.requests) per.set(r.idea, (per.get(r.idea) || 0) + 1);
    expect(Math.max(...per.values())).toBeGreaterThan(4);
    expect(per.size).toBeGreaterThan(25);
    expect(backlog.requests.filter((r) => r.vague).length).toBeGreaterThan(3);
    expect(new Set(backlog.requests.map((r) => r.type))).toEqual(new Set(['Story', 'Bug']));
    expect(backlog.requests.filter((r) => r.closed).length).toBeGreaterThan(30);
    expect(new Set(backlog.requests.map((r) => r.summary.split(' ')[0])).size).toBeGreaterThan(15);
  });
});

/** The whole own-backlog path on that backlog: Epics as ideas, ADF descriptions, PROJ-n keys, every request linked to its idea. */
async function run({ reporters }) {
  const backlog = buildBacklog();
  const snap = tinySnapshot();
  const t = harness({ snapshot: snap, vectors: tinyVectors(snap), embedder: fakeEmbedder, project: 'PROJ', jiraOptions: { issueTypes: ['Epic', 'Story', 'Bug', 'Task', 'Subtask'] }, minIdeas: 10, minLinks: 20 });
  const keys = backlog.ideas.map((i) => S.add(t.fake, 'PROJ', { type: 'Epic', summary: i.summary, description: S.adf(i.description), reporter: 'owner' }));
  let ms = 0;
  backlog.requests.forEach((r, n) => {
    const k = S.add(t.fake, 'PROJ', { type: r.type, summary: r.summary, description: S.adf(r.description), reporter: reporters ? `person-${n % 37}` : 'owner', status: r.closed ? S.DONE : S.OPEN, resolution: r.closed ? 'Done' : null, created: new Date(Date.UTC(2026, 11, 16, 20, 0, 0) + (ms += 350)).toISOString().replace('Z', '+0000') });
    t.fake.link('Relates', k, keys[r.idea]);
  });
  await t.call('useMyBacklog'); await t.queue.idle();
  await t.call('startRecover'); await t.queue.idle();
  await t.call('startSelfTest'); await t.queue.idle();
  return { t, result: (await t.call('lastSelfTest')).result, counts: await t.call('counts') };
}

describe('self-test and Recover on that backlog', () => {
  it('finds the linked idea for most requests in the replay and in the cold run, and its "very likely" is right (word-hash vectors stand in for the model here; scripts/selftest-real-backlog.mjs uses the real model)', async () => {
    const { result: r } = await run({ reporters: true });
    expect(r.n).toBe(100);
    expect(r.replay.firstPick).toBeGreaterThanOrEqual(45);
    expect(r.replay.top3).toBeGreaterThanOrEqual(60);
    expect(r.cold.firstPick).toBeGreaterThanOrEqual(35);
    expect(r.cold.firstPick).toBeGreaterThan(r.keywordCold.firstPick);
    for (const w of [r.byWord['very likely'], r.byWordCold['very likely']]) expect(w.right / w.n).toBeGreaterThanOrEqual(0.75);
  }, 60000);
  it('counts each request\'s reporter as a person when different people filed them', async () => {
    const { counts } = await run({ reporters: true });
    expect(counts.lastRecover.requestsAdded).toBe(120);
    expect(counts.lastRecover.peopleAdded).toBeGreaterThan(100);
    expect(counts.notes.people).toBeNull();
  }, 60000);
  it('when one account filed everything, each idea counts that one person and the screen says why', async () => {
    const { counts } = await run({ reporters: false });
    expect(counts.lastRecover.peopleAdded).toBe(0);
    expect(counts.ideas.every((i) => i.people === 1)).toBe(true);
    expect(counts.notes.people).toMatch(/same person, so each idea counts one person/);
  }, 60000);
});
