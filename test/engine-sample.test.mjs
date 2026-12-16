import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { harness } = require('./helpers/harness.js');

const read = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const snapshot = read('app/sample/snapshot.json');
const vectors = read('app/sample/vectors.json');
const hasModel = fs.existsSync(new URL('../src/matcher/generated/model.js', import.meta.url));

describe('the real sample backlog through the engine', () => {
  let t; let embedder;
  beforeAll(async () => {
    if (hasModel) { const { createEmbedder } = require('../src/matcher/embedder.js'); embedder = await createEmbedder(require('../src/matcher/generated')); }
    t = harness({ snapshot, vectors, embedder: embedder || { embed: async (x) => x.map(() => new Float32Array(384)) }, jiraOptions: { issueTypes: ['Task', 'Bug', 'Subtask'] } });
    await t.call('startSample');
    await t.queue.idle();
    await t.call('startRecover');
    await t.queue.idle();
  });

  it('creates every public issue once and keeps the chains', async () => {
    const status = await t.call('loadStatus');
    expect(status).toMatchObject({ state: 'done', created: 302 + 630 + 3 + 30, errorCount: 0 });
    expect(t.fake.issues.size).toBe(965);
    const linked = [...t.fake.links.values()].length;
    expect(linked).toBe(639 + 2);
  });

  it('counts every idea exactly as the snapshot states it', async () => {
    const counts = await t.call('counts');
    expect(counts.ideas).toHaveLength(302);
    for (const idea of snapshot.ideas) {
      const got = counts.ideas.find((i) => i.source === idea.key);
      expect(got.people, idea.key).toBe(idea.summary.distinctPeople);
      expect(got.votesNotCounted, idea.key).toBe(idea.summary.votesOnClosedRequests);
      expect(got.closed, idea.key).toBe(idea.summary.closedRequests);
      expect(got.votes, idea.key).toBe(idea.votes);
    }
  });

  it('shows the hero idea: 130 votes, 112 more on closed requests, 29 people', async () => {
    const counts = await t.call('counts');
    expect(counts.ideas.find((i) => i.source === 'JRACLOUD-87269')).toMatchObject({ votes: 130, votesNotCounted: 112, people: 29, closed: 4 });
  });

  it('reports the closed chain that never reaches an open idea', async () => {
    const [run] = (await t.store.list('recover_run')).map((r) => r.value);
    expect(run.deadEnds).toHaveLength(2);
    expect(run.ideas).toBe(302);
    expect(run.moves.length).toBeGreaterThan(10);
  });

  it.skipIf(!hasModel)('matches the 30 incoming public requests and proposes real ideas', async () => {
    await t.call('startQueue');
    await t.queue.idle();
    const { cards } = await t.call('queueList');
    expect(cards).toHaveLength(30);
    const words = new Set(cards.map((c) => c.confidence));
    for (const w of words) expect(['very likely', 'likely', 'check', 'no match']).toContain(w);
    for (const c of cards) { expect(c.proposals).toHaveLength(3); expect(c.sourceUrl).toMatch(/^https:\/\/jira\.atlassian\.com\/browse\//); }
  });

  it.skipIf(!hasModel)('self-test: 100 closed requests, scored next to keyword search, read only', async () => {
    t.fake.clearCalls();
    await t.call('startSelfTest');
    await t.queue.idle();
    const { result } = await t.call('lastSelfTest');
    expect(t.fake.writes()).toHaveLength(0);
    expect(result.n).toBe(100);
    expect(result.firstPick).toBeGreaterThan(result.keywordFirst);
    expect(result.cold.firstPick).toBeGreaterThan(result.keywordFirst);
    expect(result.cold.firstPick).toBeLessThanOrEqual(result.firstPick);
    expect(result.top3).toBeGreaterThanOrEqual(result.firstPick);
    expect(result.misses.length).toBe(100 - result.firstPickCount);
    if (process.env.SHOW) console.log(JSON.stringify({ n: result.n, first: result.firstPick, top3: result.top3, kw: result.keywordFirst, cold: result.cold, kw3: result.keywordTop3, byWord: result.byWord }));
  });
});
