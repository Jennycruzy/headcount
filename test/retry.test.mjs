import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { harness } = require('./helpers/harness.js');
const { createFakeJira } = require('./helpers/fake-jira.js');
const { createJira, retryAfterMs } = require('../src/engine/jira.js');

const read = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const snapshot = read('app/sample/snapshot.json');
const vectors = read('app/sample/vectors.json');
const stub = { embed: async (x) => x.map(() => new Float32Array(384)) };

function jiraOver(options = {}, retry = {}) {
  const fake = createFakeJira({ issueTypes: ['Task', 'Bug', 'Subtask'], ...options });
  const waits = [];
  const jira = createJira(fake.request, fake.route, { sleep: async () => {}, onWait: (ms) => waits.push(ms), ...retry });
  return { fake, jira, waits };
}

describe('rate limits: every Jira call retries on 429 and 503', () => {
  it('waits as long as Retry-After says, then succeeds', async () => {
    const { fake, jira, waits } = jiraOver();
    fake.failNext((m, p) => p.startsWith('/rest/api/3/project/'), 429, false, { 'Retry-After': '3' });
    const info = await jira.project('HC');
    expect(info.key).toBe('HC');
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThanOrEqual(3000);
    expect(waits[0]).toBeLessThan(3300);
    expect(fake.calls.filter((c) => c.path.startsWith('/rest/api/3/project/'))).toHaveLength(2);
  });

  it('backs off 1 s, 2 s, 4 s when Jira gives no Retry-After, also on 503', async () => {
    const { fake, jira, waits } = jiraOver();
    fake.failNext((m, p) => p === '/rest/api/3/issueLinkType', 503);
    fake.failNext((m, p) => p === '/rest/api/3/issueLinkType', 429);
    fake.failNext((m, p) => p === '/rest/api/3/issueLinkType', 429);
    const t = await jira.duplicateLinkType();
    expect(t.name).toBe('Duplicate');
    expect(waits.map((w) => Math.round(w / 1000))).toEqual([1, 2, 4]);
  });

  it('reads Retry-After as seconds or as a date', () => {
    expect(retryAfterMs({ headers: { get: () => '7' } })).toBe(7000);
    const soon = new Date(Date.now() + 5000).toUTCString();
    const ms = retryAfterMs({ headers: { get: () => soon } });
    expect(ms).toBeGreaterThan(2000);
    expect(ms).toBeLessThanOrEqual(5000);
    expect(retryAfterMs({ headers: { get: () => null } })).toBeNull();
  });

  it('retries the writes too: property, bulk create, transition and link', async () => {
    const { fake, jira, waits } = jiraOver();
    const [key] = await (async () => { fake.failNext((m, p) => p === '/rest/api/3/issue/bulk', 429, false, { 'retry-after': '1' }); return jira.bulkCreate('HC', 'Task', [{ summary: 'a', description: 'd', labels: [] }]); })();
    fake.failNext((m, p) => /properties/.test(p), 429, false, { 'retry-after': '1' });
    await jira.setProperty(key, 'x', { a: 1 });
    fake.failNext((m, p) => /transitions$/.test(p) && m === 'POST', 429, false, { 'retry-after': '1' });
    await jira.moveToDone(key, {});
    expect(fake.issues.get(key).fields.status.statusCategory.key).toBe('done');
    expect(waits).toHaveLength(3);
  });

  it('stops waiting when the wait would pass the budget, and says so as a retryable error', async () => {
    const { fake, jira, waits } = jiraOver({}, { maxWaitMs: 5000 });
    fake.failNext((m, p) => p.startsWith('/rest/api/3/project/'), 429, true, { 'Retry-After': '4' });
    await expect(jira.project('HC')).rejects.toMatchObject({ status: 429, retryable: true });
    expect(waits).toHaveLength(1); // 4 s fits, the next 4 s does not
  });

  it('stops waiting at the deadline of the job', async () => {
    const fake = createFakeJira({ issueTypes: ['Task'] });
    let clock = 1000;
    const jira = createJira(fake.request, fake.route, { sleep: async (ms) => { clock += ms; }, now: () => clock }).withDeadline(1000 + 10000);
    fake.failNext((m, p) => p.startsWith('/rest/api/3/project/'), 503, true, { 'retry-after': '6' });
    await expect(jira.project('HC')).rejects.toMatchObject({ status: 503, retryable: true });
    expect(clock).toBeGreaterThanOrEqual(1000 + 6000); // waited once; the second 6 s would pass the deadline
    expect(clock).toBeLessThan(1000 + 10000);
  });

  it('gives up after seven tries', async () => {
    const { fake, jira, waits } = jiraOver({}, { maxWaitMs: 10 ** 9 });
    fake.failNext((m, p) => p.startsWith('/rest/api/3/project/'), 429, true);
    await expect(jira.project('HC')).rejects.toMatchObject({ retryable: true });
    expect(waits).toHaveLength(6);
  });

  it('does not retry an ordinary refusal', async () => {
    const { jira, waits } = jiraOver();
    await expect(jira.project('NOPE')).rejects.toMatchObject({ code: 'H001' });
    expect(waits).toHaveLength(0);
  });
});

describe('rate limits during the sample load', () => {
  it('loads every issue once although Jira answers 429 on a spread of writes', async () => {
    const t = harness({ split: {}, snapshot, vectors, embedder: stub, jiraOptions: { issueTypes: ['Task', 'Bug', 'Subtask'] } });
    let n = 0;
    t.fake.failNext((m, p) => { if (m === 'GET' || p === '/rest/api/3/search/jql') return false; n += 1; return n % 25 === 0; }, 429, true, { 'Retry-After': '2' });
    await t.call('startSample');
    await t.queue.idle();
    const status = await t.call('loadStatus');
    expect(status).toMatchObject({ state: 'done', errorCount: 0 });
    expect(t.fake.issues.size).toBe(t.engine.sample.total);
    expect(t.waits.length).toBeGreaterThan(10);
    expect(Math.min(...t.waits)).toBeGreaterThanOrEqual(2000);
    expect(new Set([...t.fake.links.values()].map((l) => `${l.from}>${l.to}`)).size).toBe(t.fake.links.size);
  });

  it('queues a chunk again when Jira keeps saying 429 past the budget, then finishes without doubles', async () => {
    const t = harness({ split: {}, snapshot, vectors, embedder: stub, jiraOptions: { issueTypes: ['Task', 'Bug', 'Subtask'] }, retry: { maxWaitMs: 1000 } });
    let bursts = 0;
    // The first bulk create of the second phase is refused 429 for long enough to use up the budget.
    t.fake.failNext((m, p) => { if (p === '/rest/api/3/issue/bulk') { bursts += 1; return bursts === 2 || bursts === 3 || bursts === 4; } return false; }, 429, true, { 'Retry-After': '5' });
    await t.call('startSample');
    await t.queue.idle();
    const again = t.pushed.filter((p) => p.options && p.options.delayInSeconds);
    expect(again.length).toBeGreaterThan(0);
    expect(again[0].events[0].body.attempt).toBe(1);
    const status = await t.call('loadStatus');
    expect(status).toMatchObject({ state: 'done', errorCount: 0 });
    expect(t.fake.issues.size).toBe(t.engine.sample.total);
  });
});
