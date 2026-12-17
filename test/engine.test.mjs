import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { tinySnapshot, tinyVectors, fakeEmbedder, h } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const { writeLink, removeLinks, ApprovalRequired } = require('../src/engine/links.js');
const { CODES } = require('../src/engine/codes.js');

const make = (jiraOptions = {}) => {
  const snapshot = tinySnapshot();
  return { snapshot, ...harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder, jiraOptions }) };
};
const loadSample = async (t) => {
  const r = await t.call('startSample');
  expect(r.ok).toBe(true);
  await t.queue.idle();
  return t.call('loadStatus');
};
const bySource = (t, source) => [...t.fake.issues.values()].find((i) => i.props['headcount-source'] && i.props['headcount-source'].key === source);

describe('links need an approval', () => {
  it('refuses to write a link without who approved and how', async () => {
    const t = make();
    const a = t.fake.addIssue('HC', { summary: 'a', issuetype: 'Task' });
    const b = t.fake.addIssue('HC', { summary: 'b', issuetype: 'Task' });
    for (const approval of [undefined, null, {}, { by: 'u' }, { by: 'u', at: 'x' }]) {
      await expect(writeLink({ jira: t.jira, requestKey: a.key, ideaKey: b.key, approval })).rejects.toBeInstanceOf(ApprovalRequired);
    }
    expect(t.fake.links.size).toBe(0);
    expect(t.fake.writes()).toHaveLength(0);
  });

  it('writes the link once approved, and the request reads "duplicates" the idea', async () => {
    const t = make();
    const a = t.fake.addIssue('HC', { summary: 'a', issuetype: 'Task' });
    const b = t.fake.addIssue('HC', { summary: 'b', issuetype: 'Task' });
    await writeLink({ jira: t.jira, requestKey: a.key, ideaKey: b.key, approval: { by: 'u', at: 'now', via: 'queue' } });
    const links = await t.jira.linksOf(a.key);
    expect(links).toEqual([expect.objectContaining({ type: 'Duplicate', direction: 'outward', key: b.key })]);
  });

  it('reads the link back and flips it once when the site reads it the other way round', async () => {
    const t = make({ flip: true });
    const a = t.fake.addIssue('HC', { summary: 'a', issuetype: 'Task' });
    const b = t.fake.addIssue('HC', { summary: 'b', issuetype: 'Task' });
    await writeLink({ jira: t.jira, requestKey: a.key, ideaKey: b.key, approval: { by: 'u', at: 'now', via: 'queue' } });
    expect(t.fake.links.size).toBe(1);
    expect((await t.jira.linksOf(a.key))[0].direction).toBe('outward');
    expect((await t.jira.linksOf(b.key))[0].direction).toBe('inward');
  });

  it('writing the same link twice leaves one link', async () => {
    const t = make();
    const a = t.fake.addIssue('HC', { summary: 'a', issuetype: 'Task' });
    const b = t.fake.addIssue('HC', { summary: 'b', issuetype: 'Task' });
    const approval = { by: 'u', at: 'now', via: 'queue' };
    await writeLink({ jira: t.jira, requestKey: a.key, ideaKey: b.key, approval });
    await writeLink({ jira: t.jira, requestKey: a.key, ideaKey: b.key, approval });
    expect(t.fake.links.size).toBe(1);
    expect(await removeLinks({ jira: t.jira, requestKey: a.key, ideaKey: b.key })).toBe(1);
    expect(t.fake.links.size).toBe(0);
  });
});

describe('load sample backlog', () => {
  it('creates every public issue with its label, property and one-line description, and nothing else', async () => {
    const t = make();
    const status = await loadSample(t);
    const expected = 3 + 4 + 2 + 3; // ideas, closed requests, loose ends, incoming
    expect(status.state).toBe('done');
    expect(status.created).toBe(expected);
    expect(status.errorCount).toBe(0);
    expect(t.fake.issues.size).toBe(expected);
    for (const issue of t.fake.issues.values()) {
      const p = issue.props['headcount-source'];
      expect(issue.fields.labels).toContain('sample');
      expect(Object.keys(p).sort()).toEqual(['commenterHashes', 'created', 'key', 'reporterHash', 'url', 'votes']);
      expect(issue.fields.description.content[0].content[0].text).toBe(`Public request ${p.key}: ${p.url}`);
    }
    const ideaIssue = bySource(t, 'PUB-1');
    expect(ideaIssue.fields.labels).toEqual(['headcount-idea', 'sample']);
    expect(ideaIssue.fields.issuetype.name).toBe('Suggestion');
    expect(bySource(t, 'PUB-11').fields.issuetype.name).toBe('Task');
  });

  it('uses Task for ideas when the project has no Idea or Suggestion type', async () => {
    const t = make({ issueTypes: ['Task', 'Bug'] });
    await loadSample(t);
    expect(bySource(t, 'PUB-1').fields.issuetype.name).toBe('Task');
  });

  it('moves closed requests to a done status with resolution Duplicate, and leaves ideas and incoming requests open', async () => {
    const t = make();
    await loadSample(t);
    expect(bySource(t, 'PUB-11').fields.status.statusCategory.key).toBe('done');
    expect(bySource(t, 'PUB-11').fields.resolution).toEqual({ name: 'Duplicate' });
    expect(bySource(t, 'PUB-1').fields.status.statusCategory.key).toBe('new');
    expect(bySource(t, 'PUB-101').fields.status.statusCategory.key).toBe('new');
  });

  it('closes without a resolution when the screen does not take one', async () => {
    const t = make({ resolutionScreen: false });
    await loadSample(t);
    expect(bySource(t, 'PUB-11').fields.status.statusCategory.key).toBe('done');
  });

  it('keeps the real chains: a request can point at another closed request', async () => {
    const t = make();
    await loadSample(t);
    const r13 = bySource(t, 'PUB-13');
    const links = await t.jira.linksOf(r13.key);
    expect(links).toEqual([expect.objectContaining({ type: 'Duplicate', direction: 'outward', key: bySource(t, 'PUB-11').key })]);
    const end = await t.jira.linksOf(bySource(t, 'PUB-91').key);
    expect(end.map((l) => l.key)).toEqual([bySource(t, 'PUB-92').key]);
  });

  it('is safe to run again: nothing is created twice', async () => {
    const t = make();
    await loadSample(t);
    const before = t.fake.issues.size;
    const linksBefore = t.fake.links.size;
    const second = await loadSample(t);
    expect(t.fake.issues.size).toBe(before);
    expect(t.fake.links.size).toBe(linksBefore);
    expect(second.errorCount).toBe(0);
  });

  it('finishes a half-done load: issues created but not yet closed or linked', async () => {
    const t = make();
    await t.call('startSample');
    await t.queue.idle();
    // Undo part of the work as if a job had stopped midway.
    const r11 = bySource(t, 'PUB-11');
    r11.fields.status = { name: 'To Do', statusCategory: { key: 'new' } };
    for (const [id, l] of t.fake.links) if (l.from === r11.key) t.fake.links.delete(id);
    const entry = await t.store.get('sample_map', 'PUB-11');
    await t.store.set('sample_map', 'PUB-11', { ...entry, done: {} });
    const before = t.fake.issues.size;
    await loadSample(t);
    expect(t.fake.issues.size).toBe(before);
    expect(r11.fields.status.statusCategory.key).toBe('done');
    expect((await t.jira.linksOf(r11.key)).filter((l) => l.direction === 'outward')).toHaveLength(1);
  });

  it('creates issues 50 at a time at most', async () => {
    const snapshot = tinySnapshot();
    const base = snapshot.ideas[2];
    for (let i = 0; i < 120; i++) snapshot.ideas.push({ ...base, key: `PUB-${500 + i}`, title: `Extra idea ${i}`, requests: [] });
    const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder });
    await t.call('startSample');
    await t.queue.idle();
    const bulks = t.fake.calls.filter((c) => c.path === '/rest/api/3/issue/bulk');
    expect(bulks.length).toBeGreaterThan(2);
    expect(Math.max(...bulks.map((c) => c.body.issueUpdates.length))).toBeLessThanOrEqual(50);
    expect([...t.fake.issues.values()].filter((i) => i.fields.labels.includes('headcount-idea'))).toHaveLength(123);
  });

  it('answers H001 when the app cannot read the project', async () => {
    const t = make();
    const r = await t.call('startSample', {}, { accountId: 'u', extension: { project: { key: 'NOPE' } } });
    expect(r).toMatchObject({ ok: false, code: 'H001', message: CODES.H001 });
  });
});

describe('recover', () => {
  it('walks every closed request and chain, adds the people, and shows votes as a separate number', async () => {
    const t = make();
    await loadSample(t);
    await t.call('startRecover');
    await t.queue.idle();
    const counts = await t.call('counts');
    const byKey = Object.fromEntries(counts.ideas.map((i) => [i.source, i]));
    // PUB-1: idea reporter 1, commenters 2 and 3; requests add 4, 5, 6 (2 and 1 repeat).
    expect(byKey['PUB-1']).toMatchObject({ people: 6, own: 3, votes: 40, votesNotCounted: 10, closed: 3 });
    // PUB-2: person 1 is on both ideas and counts once on each.
    expect(byKey['PUB-2']).toMatchObject({ people: 2, own: 1, votesNotCounted: 9 });
    expect(byKey['PUB-3']).toMatchObject({ people: 4, closed: 0 });
    expect(counts.lastRecover).toMatchObject({ ideas: 3, requestsAdded: 4, peopleAdded: 4 });
  });

  it('matches the numbers the snapshot states for each idea', async () => {
    const t = make();
    await loadSample(t);
    await t.call('startRecover');
    await t.queue.idle();
    const counts = await t.call('counts');
    for (const idea of t.snapshot.ideas) {
      const people = new Set([idea.reporter, ...idea.commenters]);
      let votes = 0;
      for (const r of idea.requests) { people.add(r.reporter); r.commenters.forEach((c) => people.add(c)); votes += r.votes; }
      const got = counts.ideas.find((i) => i.source === idea.key);
      expect(got.people).toBe(people.size);
      expect(got.votesNotCounted).toBe(votes);
    }
  });

  it('writes the headcount property on each idea and records the run', async () => {
    const t = make();
    await loadSample(t);
    await t.call('startRecover');
    await t.queue.idle();
    const idea = bySource(t, 'PUB-1');
    expect(idea.props.headcount).toMatchObject({ people: 6, votes_unresolved: 10, sources: { idea: 3, closed_requests: 3, linked_requests: 0 } });
    const runs = await t.store.list('recover_run');
    expect(runs).toHaveLength(1);
    expect(runs[0].value).toMatchObject({ ideas: 3, chainsWalked: 5, deadEnds: [bySource(t, 'PUB-91').key] });
  });

  it('reports the ranking moves: ideas that climbed once the closed requests were added', async () => {
    const t = make();
    await loadSample(t);
    await t.call('startRecover');
    await t.queue.idle();
    const [run] = (await t.store.list('recover_run')).map((r) => r.value);
    const pub1 = bySource(t, 'PUB-1').key;
    const move = run.moves.find((m) => m.idea === pub1);
    expect(move.to).toBeLessThan(move.from);
    expect(move.change).toBe(move.from - move.to);
  });

  it('keeps the count in storage and answers H003 when a property does not save', async () => {
    const t = make();
    await loadSample(t);
    t.fake.failNext((m, p) => m === 'PUT' && /properties\/headcount$/.test(p), 500, true);
    await t.call('startRecover');
    await t.queue.idle();
    const [job] = (await t.store.list('job', 'recover-')).map((r) => r.value);
    expect(job.state).toBe('done');
    expect(job.result.code).toBe('H003');
    expect(job.result.propertyFailures.length).toBe(3);
    expect((await t.call('counts')).ideas).toHaveLength(3);
  });

  it('answers H004 when the project has no ideas', async () => {
    const t = make();
    t.fake.addIssue('HC', { summary: 'just a task', issuetype: 'Task' });
    await t.call('startRecover');
    await t.queue.idle();
    const [job] = (await t.store.list('job', 'recover-')).map((r) => r.value);
    expect(job.state).toBe('failed');
    expect(job.error).toMatchObject({ code: 'H004', message: CODES.H004 });
  });
});

describe('codes', () => {
  it('has the five sentences, word for word', () => {
    expect(CODES.H001).toBe("HEADCOUNT can't read this project. Ask a Jira admin to give the app access, then press Retry.");
    expect(CODES.H002).toBe('The matcher took too long on this request. It will try again in the next run.');
    expect(CODES.H003).toBe("This idea's count field didn't save. We kept the count in HEADCOUNT; press Retry to write it again.");
    expect(CODES.H004).toBe('No ideas found in the chosen projects. Pick the project where your ideas live, or change which issue types count as ideas.');
    expect(CODES.H005).toBe('This link was undone. Counts are back to what they were.');
  });
});
