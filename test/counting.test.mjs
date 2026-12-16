import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { toIssue, countIdeas, walkToIdeas, toRecord, toProperty, addRequest, rank } = require('../src/engine/counting.js');

const raw = (key, { labels = [], done = false, links = [], reporter, commenters = [], votes = 0, type = 'Task' } = {}) => ({
  key,
  fields: {
    summary: key, labels, issuetype: { name: type }, votes: { votes },
    status: { statusCategory: { key: done ? 'done' : 'new' } },
    reporter: reporter ? { accountId: reporter, accountType: 'atlassian' } : null,
    comment: { comments: commenters.map((c) => ({ author: { accountId: c, accountType: 'atlassian' } })) },
    issuelinks: links.map((l, i) => ({ id: `${key}-${i}`, type: { name: 'Duplicate' }, [l.dir === 'in' ? 'inwardIssue' : 'outwardIssue']: { key: l.key } })),
  },
});
const model = (...list) => new Map(list.map((r) => [r.key, toIssue(r)]));
const idea = (key, o = {}) => raw(key, { labels: ['headcount-idea'], ...o });
const dup = (key, to, o = {}) => raw(key, { done: true, links: [{ dir: 'out', key: to }], ...o });

describe('counting people', () => {
  it('counts a person once per idea, however many requests they made', () => {
    const issues = model(idea('I-1', { reporter: 'ann' }), dup('R-1', 'I-1', { reporter: 'bob' }), dup('R-2', 'I-1', { reporter: 'bob', commenters: ['ann', 'cy'] }), dup('R-3', 'I-1', { reporter: 'cy' }));
    const { byIdea } = countIdeas(issues);
    expect([...byIdea.get('I-1').people].sort()).toEqual(['ann', 'bob', 'cy']);
  });

  it('counts the same person on two different ideas, once on each', () => {
    const issues = model(idea('I-1'), idea('I-2'), dup('R-1', 'I-1', { reporter: 'bob' }), dup('R-2', 'I-2', { reporter: 'bob' }));
    const { byIdea } = countIdeas(issues);
    expect(byIdea.get('I-1').people.size).toBe(1);
    expect(byIdea.get('I-2').people.size).toBe(1);
  });

  it('follows a chain of closed requests to the open idea', () => {
    const issues = model(idea('I-1'), dup('R-1', 'I-1', { reporter: 'ann' }), dup('R-2', 'R-1', { reporter: 'bob', votes: 7 }), dup('R-3', 'R-2', { reporter: 'cy' }));
    const { byIdea } = countIdeas(issues);
    const c = byIdea.get('I-1');
    expect([...c.people].sort()).toEqual(['ann', 'bob', 'cy']);
    expect(c.closed).toBe(3);
    expect(c.votesOnClosed).toBe(7);
  });

  it('ends a loop of requests that point at each other, counting each request once', () => {
    const issues = model(idea('I-1'), dup('R-1', 'R-2', { reporter: 'ann' }), dup('R-2', 'R-3', { reporter: 'bob' }), dup('R-3', 'R-1', { reporter: 'cy' }));
    const walk = walkToIdeas('R-1', issues);
    expect(walk.deadEnd).toBe(true);
    expect(walk.visited.sort()).toEqual(['R-1', 'R-2', 'R-3']);
    const { byIdea, deadEnds } = countIdeas(issues);
    expect(byIdea.get('I-1').people.size).toBe(0);
    expect(deadEnds.sort()).toEqual(['R-1', 'R-2', 'R-3']);
  });

  it('ends a loop that has a way out to the idea and still counts each request once', () => {
    const r2 = dup('R-2', 'R-1', { reporter: 'bob', votes: 4 });
    r2.fields.issuelinks.push({ id: 'y', type: { name: 'Duplicate' }, outwardIssue: { key: 'I-1' } });
    const issues = model(idea('I-1'), dup('R-1', 'R-2', { reporter: 'ann', votes: 3 }), r2);
    const c = countIdeas(issues).byIdea.get('I-1');
    expect([...c.requests].sort()).toEqual(['R-1', 'R-2']);
    expect(c.votesOnClosed).toBe(7);
  });

  it('keeps votes apart from people: votes never add people', () => {
    const issues = model(idea('I-1', { reporter: 'ann', votes: 100 }), dup('R-1', 'I-1', { reporter: 'bob', votes: 50 }));
    const c = countIdeas(issues).byIdea.get('I-1');
    expect(c.people.size).toBe(2);
    expect(c.votes).toBe(100);
    expect(c.votesOnClosed).toBe(50);
  });

  it('reports a closed request whose chain never reaches an open idea', () => {
    const issues = model(idea('I-1'), dup('R-1', 'R-2'), dup('R-2', 'R-9'));
    expect(countIdeas(issues).deadEnds.sort()).toEqual(['R-1', 'R-2']);
  });

  it('also reports a closed duplicate that points at nothing', () => {
    const issues = model(idea('I-1'), { ...raw('R-1', { done: true }), fields: { ...raw('R-1', { done: true }).fields, resolution: { name: 'Duplicate' } } });
    expect(countIdeas(issues).deadEnds).toEqual(['R-1']);
  });

  it('does not count the app as a person', () => {
    const r = raw('I-1', { labels: ['headcount-idea'] });
    r.fields.reporter = { accountId: 'app-1', accountType: 'app' };
    expect(toIssue(r).people).toEqual([]);
  });

  it('reads people from the headcount-source property when the issue has one', () => {
    const r = raw('I-1', { labels: ['sample'] });
    r.properties = { 'headcount-source': { key: 'PUB-1', url: 'u', created: 'c', votes: 4, reporterHash: 'aa', commenterHashes: ['bb', 'cc'] } };
    const issue = toIssue(r);
    expect(issue.people).toEqual(['aa', 'bb', 'cc']);
    expect(issue.votes).toBe(4);
  });
});

describe('records and ranking', () => {
  it('writes a small property: people, votes not counted, sources, updated', () => {
    const issues = model(idea('I-1', { reporter: 'ann' }), dup('R-1', 'I-1', { reporter: 'bob', votes: 5 }));
    const rec = toRecord(countIdeas(issues).byIdea.get('I-1'), 'T');
    expect(toProperty(rec)).toEqual({ people: 2, votes_unresolved: 5, sources: { idea: 1, closed_requests: 1, linked_requests: 0 }, updated: 'T' });
  });

  it('adds one approved request to a record without touching the old one', () => {
    const issues = model(idea('I-1', { reporter: 'ann' }), dup('R-1', 'I-1', { reporter: 'bob' }));
    const before = toRecord(countIdeas(issues).byIdea.get('I-1'), 'T0');
    const frozen = JSON.stringify(before);
    const after = addRequest(before, toIssue(raw('R-9', { reporter: 'cy', commenters: ['ann'], votes: 2 })), 'T1');
    expect(after.people).toEqual(['ann', 'bob', 'cy']);
    expect(after.linkedRequests).toBe(1);
    expect(after.votesOnLinked).toBe(2);
    expect(JSON.stringify(before)).toBe(frozen);
  });

  it('adding the same request twice changes nothing', () => {
    const rec = toRecord(countIdeas(model(idea('I-1'))).byIdea.get('I-1'), 'T0');
    const r = toIssue(raw('R-9', { reporter: 'cy' }));
    const once = addRequest(rec, r, 'T1');
    expect(addRequest(once, r, 'T2')).toBe(once);
  });

  it('ranks by people, ties by key', () => {
    const a = toRecord({ idea: 'I-2', own: new Set(), people: new Set(['a', 'b']), votes: 0, votesOnClosed: 0, votesOnLinked: 0, requests: [], closed: 0, linkedOpen: 0 }, 'T');
    const b = toRecord({ idea: 'I-1', own: new Set(), people: new Set(['a', 'b']), votes: 0, votesOnClosed: 0, votesOnLinked: 0, requests: [], closed: 0, linkedOpen: 0 }, 'T');
    const c = toRecord({ idea: 'I-3', own: new Set(), people: new Set(['a', 'b', 'c']), votes: 0, votesOnClosed: 0, votesOnLinked: 0, requests: [], closed: 0, linkedOpen: 0 }, 'T');
    expect(rank([a, b, c]).map((r) => r.idea)).toEqual(['I-3', 'I-1', 'I-2']);
  });
});
