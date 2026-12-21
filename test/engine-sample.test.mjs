import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import crypto from 'node:crypto';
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
    t = harness({ split: {}, snapshot, vectors, embedder: embedder || { embed: async (x) => x.map(() => new Float32Array(384)) }, jiraOptions: { issueTypes: ['Task', 'Bug', 'Subtask'] } });
    await t.call('startSample');
    await t.queue.idle();
    await t.call('startRecover');
    await t.queue.idle();
  });

  it('creates every public issue once and keeps the chains', async () => {
    const status = await t.call('loadStatus');
    // 302 ideas, 605 closed requests, 3 loose ends, 25 held-back requests, 5 recent public suggestions
    expect(status).toMatchObject({ state: 'done', created: 302 + 605 + 3 + 25 + 5, errorCount: 0 });
    expect(t.fake.issues.size).toBe(940);
    const linked = [...t.fake.links.values()].length;
    expect(linked).toBe(614 + 2); // the held-back requests carry no link
  });

  it('counts every idea exactly as the snapshot states it', async () => {
    const counts = await t.call('counts');
    expect(counts.ideas).toHaveLength(302);
    for (const idea of t.engine.sample.snapshot.ideas) {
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

  it('gives the agent and the weekly page the same totals, places and waiting requests as the Map', async () => {
    const { ranking, biggestClimbs, topChanges, closedCounts } = await import('../static/headcount-ui/src/model.ts');
    const ui = read('static/headcount-ui/src/generated/sample-ui.json');
    const source = new Map((await t.store.list('sample_map')).map((e) => [e.value.jira, e.id]));
    const r = await t.engine.actions.demandShift({ days: '7' }, {});
    expect(r.stillUnmatched).toBe(ui.incoming.length);
    expect(r.lastRecover.requestsCounted).toBe(closedCounts(ui.ideas).all);
    expect(r.lastRecover.peopleFound).toBe(ui.ideas.reduce((n, i) => n + i.people - i.own, 0));
    const said = (list) => list.map((c) => [source.get(c.idea), c.placeFrom, c.placeTo, c.peopleNow]);
    const shown = (list) => list.map((c) => [c.idea.k, c.was, c.rank, c.idea.people]);
    expect(ranking(ui.ideas, 'people', true)).toHaveLength(302);
    expect(said(r.lastRecover.climbers)).toEqual(shown(biggestClimbs(ui.ideas, 5)));
    expect(said(r.lastRecover.newInTop10)).toEqual(shown(topChanges(ui.ideas).entered));
    expect(said(r.lastRecover.newInTop10)).toEqual([['JRACLOUD-66760', 17, 9, 261]]);
  });

  it('reports the closed chain that never reaches an open idea', async () => {
    const [run] = (await t.store.list('recover_run')).map((r) => r.value);
    expect(run.deadEnds).toHaveLength(2);
    expect(run.ideas).toBe(302);
    expect(run.moves.length).toBeGreaterThan(10);
  });

  it('holds back 25 real closed requests by a fixed rule: open, unlinked, not counted, and kept out of the idea they came from', async () => {
    const held = t.engine.sample.heldBack;
    expect(held).toHaveLength(25);
    // The rule, written out here again: closed straight into one idea, not the start of a chain, idea keeps two others, not the example, first 25 by sha256.
    const parents = new Set(snapshot.ideas.flatMap((i) => i.requests.map((r) => r.parent)));
    const under = new Map();
    for (const i of snapshot.ideas) for (const r of i.requests) under.set(r.key, (under.get(r.key) || 0) + 1);
    const eligible = snapshot.ideas.filter((i) => i.key !== 'JRACLOUD-87269' && i.requests.length >= 3)
      .flatMap((i) => i.requests.filter((r) => r.depth === 1 && r.parent === i.key && under.get(r.key) === 1 && !parents.has(r.key)));
    const sha = (k) => crypto.createHash('sha256').update(k).digest('hex');
    const expected = eligible.map((r) => r.key).sort((a, b) => sha(a).localeCompare(sha(b))).slice(0, 25);
    expect(held.map((h) => h.key)).toEqual(expected);
    const map = new Map((await t.store.list('sample_map')).map((e) => [e.id, e.value]));
    for (const h of held) {
      const issue = t.fake.issues.get(map.get(h.key).jira);
      expect(issue.fields.status.statusCategory.key, h.key).not.toBe('done');
      expect([...t.fake.links.values()].some((l) => l.from === issue.key || l.to === issue.key), h.key).toBe(false);
      expect(t.engine.sample.snapshot.ideas.find((i) => i.key === h.answer).requests.some((r) => r.key === h.key)).toBe(false);
      expect(t.engine.sample.vectors[h.answer].requests).toHaveLength(t.engine.sample.snapshot.ideas.find((i) => i.key === h.answer).requests.length);
    }
    // Recover counted none of them: nobody on those requests is on the idea yet.
    const counts = await t.call('counts');
    for (const h of held) {
      const rec = (await t.store.get('idea_count', map.get(h.answer).jira));
      expect(rec.requests).not.toContain(map.get(h.key).jira);
    }
    expect(counts.ideas).toHaveLength(302);
  });

  it.skipIf(!hasModel)('matches the 30 incoming public requests and proposes real ideas', async () => {
    await t.call('startQueue');
    await t.queue.idle();
    const { cards } = await t.call('queueList');
    expect(cards).toHaveLength(30);
    const words = new Set(cards.map((c) => c.confidence));
    for (const w of words) expect(['very likely', 'likely', 'check', 'no match']).toContain(w);
    for (const c of cards) { expect(c.proposals).toHaveLength(3); expect(c.sourceUrl).toMatch(/^https:\/\/jira\.atlassian\.com\/browse\//); }
    // 25 real closed requests held back and 5 recent suggestions; the answer is not on the card
    expect(cards.filter((c) => c.publicStatus === 'closed')).toHaveLength(25);
    expect(cards.filter((c) => c.publicStatus === 'open')).toHaveLength(5);
    for (const c of cards) expect(c.answer).toBeUndefined();
    expect(JSON.stringify(cards)).not.toContain('"answer"');
    if (process.env.SHOW) console.log('queue words', JSON.stringify(cards.reduce((a, c) => { a[c.confidence] = (a[c.confidence] || 0) + 1; return a; }, {})));
  });

  it.skipIf(!hasModel)('after a person decides, the card shows the idea the public tracker closed the request into, and the summary counts the matches', async () => {
    const map = new Map((await t.store.list('sample_map')).map((e) => [e.id, e.value]));
    const before = await t.call('queueList');
    const heldCards = before.cards.filter((c) => c.publicStatus === 'closed');
    const heldByJira = new Map(t.engine.sample.heldBack.map((h) => [map.get(h.key).jira, h]));
    expect(before.summary).toEqual({ decided: 0, matchedPublic: 0 });
    // Approve the first idea proposed for two held-back cards, and a different idea for a third.
    const [a, b, c] = heldCards;
    const ra = await t.call('approve', { request: a.request, idea: a.proposals[0].key });
    const answerA = heldByJira.get(a.request).answer;
    expect(ra.answer).toMatchObject({ source: answerA, matched: map.get(answerA).jira === a.proposals[0].key });
    const wrong = [b.proposals[0], b.proposals[1], b.proposals[2]].find((p) => p.key !== map.get(heldByJira.get(b.request).answer).jira);
    const rb = await t.call('approve', { request: b.request, idea: wrong.key });
    expect(rb.answer.matched).toBe(false);
    const right = map.get(heldByJira.get(c.request).answer).jira;
    // the right idea may not be among the three proposals; approving it by key still works and reads as a match
    const rc = await t.call('approve', { request: c.request, idea: right });
    expect(rc.answer).toMatchObject({ key: right, matched: true });
    const after = await t.call('queueList');
    expect(after.summary.decided).toBe(3);
    expect(after.summary.matchedPublic).toBe([ra, rb, rc].filter((r) => r.answer.matched).length);
    // the people on the idea now include the request's people
    const counts = await t.call('counts');
    const idea = counts.ideas.find((i) => i.key === right);
    const raw = snapshot.ideas.find((i) => i.key === heldByJira.get(c.request).answer);
    expect(idea.people).toBeLessThanOrEqual(raw.summary.distinctPeople);
    expect(idea.people).toBeGreaterThanOrEqual(t.engine.sample.snapshot.ideas.find((i) => i.key === raw.key).summary.distinctPeople);
    // Undo hides the answer again and takes the people back out.
    await t.call('undo', { undoId: rc.undoId });
    expect((await t.call('queueList')).summary.decided).toBe(2);
  });

  it.skipIf(!hasModel)('self-test: 100 closed requests, scored next to keyword search, read only', async () => {
    // A fresh site, so the earlier tests' approvals are not in it.
    const fresh = harness({ split: {}, snapshot, vectors, embedder, jiraOptions: { issueTypes: ['Task', 'Bug', 'Subtask'] } });
    await fresh.call('startSample'); await fresh.queue.idle();
    fresh.fake.clearCalls();
    await fresh.call('startSelfTest');
    await fresh.queue.idle();
    const { result } = await fresh.call('lastSelfTest');
    expect(fresh.fake.writes()).toHaveLength(0);
    expect(result.n).toBe(100);
    expect(result.replay.firstPick).toBeGreaterThan(result.keyword.firstPick);
    expect(result.replay.top3).toBeGreaterThan(result.keyword.top3);
    expect(result.cold.firstPick).toBeGreaterThan(result.keywordCold.firstPick);
    expect(result.cold.top3).toBeGreaterThanOrEqual(result.cold.firstPick);
    // as it would have happened is never harder than the cold run: it knows the earlier requests of each idea
    expect(result.replay.firstPick).toBeGreaterThanOrEqual(result.cold.firstPick);
    expect(result.misses.length).toBe(100 - result.replay.firstPickCount);
    // The offline script and the site run the same code on the same data: the committed numbers are what the engine computes now.
    const saved = read('evidence/selftest.json');
    for (const k of ['replay', 'keyword', 'cold', 'keywordCold']) expect(result[k], k).toEqual(saved[k]);
    expect(result.byWord).toEqual(saved.byWord);
    expect(result.misses.map((m) => m.publicKey)).toEqual(saved.misses.map((m) => m.request));
    expect(saved.n).toBe(100);
  });
});
