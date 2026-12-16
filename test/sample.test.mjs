import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const file = (p) => new URL(`../${p}`, import.meta.url);
const snapshot = JSON.parse(fs.readFileSync(file('app/sample/snapshot.json'), 'utf8'));
const vectors = JSON.parse(fs.readFileSync(file('app/sample/vectors.json'), 'utf8'));
const hasModel = fs.existsSync(file('src/matcher/generated/model.js'));

describe('sample snapshot', () => {
  it('matches its locked sha256', () => {
    const sha = crypto.createHash('sha256').update(fs.readFileSync(file('app/sample/snapshot.json'))).digest('hex');
    expect(sha).toBe(fs.readFileSync(file('evidence/sample.sha256'), 'utf8').trim());
  });

  it('holds about 300 ideas with closed requests, and the named hero issues', () => {
    expect(snapshot.ideas.length).toBeGreaterThanOrEqual(290);
    expect(snapshot.ideas.length).toBeLessThanOrEqual(320);
    for (const key of ['JRACLOUD-87269', 'JRACLOUD-34049']) expect(snapshot.ideas.some((i) => i.key === key)).toBe(true);
    const dead = snapshot.closedWithoutOpenIdea.map((r) => r.key);
    expect(dead).toEqual(expect.arrayContaining(['JRACLOUD-91573', 'JRACLOUD-91574']));
    expect(snapshot.fetched).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('keeps only facts: no description or comment text anywhere', () => {
    const ideaKeys = ['key', 'title', 'url', 'created', 'resolved', 'status', 'resolution', 'votes', 'comments', 'reporter', 'commenters', 'links', 'requests', 'summary'];
    const requestKeys = ['key', 'title', 'url', 'created', 'resolved', 'status', 'resolution', 'votes', 'comments', 'reporter', 'commenters', 'links', 'parent', 'depth'];
    for (const idea of snapshot.ideas) {
      expect(Object.keys(idea).every((k) => ideaKeys.includes(k))).toBe(true);
      for (const r of idea.requests) expect(Object.keys(r).every((k) => requestKeys.includes(k))).toBe(true);
    }
    expect(JSON.stringify(snapshot)).not.toMatch(/"(description|body|text)"/);
  });

  it('links every row to its public source issue', () => {
    for (const idea of snapshot.ideas) {
      expect(idea.url).toBe(`https://jira.atlassian.com/browse/${idea.key}`);
      for (const r of idea.requests) expect(r.url).toBe(`https://jira.atlassian.com/browse/${r.key}`);
    }
  });

  it('identifies people only by twelve-character hashes', () => {
    const ok = (h) => h === null || /^[0-9a-f]{12}$/.test(h);
    for (const idea of snapshot.ideas) {
      expect(ok(idea.reporter)).toBe(true);
      idea.commenters.forEach((h) => expect(ok(h)).toBe(true));
      for (const r of idea.requests) { expect(ok(r.reporter)).toBe(true); r.commenters.forEach((h) => expect(ok(h)).toBe(true)); }
    }
  });

  it('counts people once per idea, and votes apart from people', () => {
    const hero = snapshot.ideas.find((i) => i.key === 'JRACLOUD-87269');
    const people = new Set([hero.reporter, ...hero.commenters]);
    for (const r of hero.requests) { people.add(r.reporter); r.commenters.forEach((c) => people.add(c)); }
    people.delete(null);
    expect(hero.summary.distinctPeople).toBe(people.size);
    expect(hero.summary.votesShown).toBe(hero.votes);
    expect(hero.summary.votesOnClosedRequests).toBe(hero.requests.reduce((a, r) => a + r.votes, 0));
    expect(hero.summary.votesOnClosedRequests).toBeGreaterThan(0);
  });

  it('only lists requests closed as Duplicate under each idea, with no request twice', () => {
    for (const idea of snapshot.ideas) {
      const keys = idea.requests.map((r) => r.key);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys).not.toContain(idea.key);
      for (const r of idea.requests) expect(r.resolution).toBe('Duplicate');
    }
  });
});

describe('sample vectors', () => {
  it('has a title vector and one vector per closed request for every idea', () => {
    for (const idea of snapshot.ideas) {
      expect(vectors[idea.key]).toBeTruthy();
      expect(vectors[idea.key].requests).toHaveLength(idea.requests.length);
    }
  });

  it('lets the matcher find an idea from its own title', () => {
    const { buildSampleIndex } = require('../src/sample.js');
    const { matchRequest } = require('../src/matcher/matcher.js');
    const { unpackVector } = require('../src/matcher/vectors.js');
    const index = buildSampleIndex(snapshot, vectors);
    const idea = snapshot.ideas.find((i) => i.key === 'JRACLOUD-87269');
    const r = matchRequest(index, { title: idea.title }, unpackVector(vectors[idea.key].title), { top: 3 });
    expect(r.matches[0].key).toBe('JRACLOUD-87269');
  });
});

describe.skipIf(!hasModel)('resolvers with the real model', () => {
  it('reports the sample and ranks the right idea for a plain-words request', async () => {
    const { handler } = require('../src/index.js');
    const call = (functionKey, payload) => handler({ call: { functionKey, payload }, context: {} });
    const h = await call('health');
    expect(h.ready).toBe(true);
    expect(h.ideas).toBe(snapshot.ideas.length);
    const r = await call('match', { title: 'Filter issues by whether they are on the board or in the backlog in a team-managed project' });
    expect(r.matches.map((m) => m.key)).toContain('JRACLOUD-87269');
    expect(['very likely', 'likely', 'check']).toContain(r.confidence);
    const none = await call('match', { title: '' });
    expect(none.noMatch).toBe(true);
  });

  it('never calls a request with no idea in the sample "likely" or "very likely"', async () => {
    const { handler } = require('../src/index.js');
    const call = (functionKey, payload) => handler({ call: { functionKey, payload }, context: {} });
    for (const title of ['Dark mode for the Jira mobile app on Android', 'Add support for quantum computing integrations', 'Cat pictures as avatars for the cafeteria menu']) {
      const r = await call('match', { title });
      expect(['no match', 'check']).toContain(r.confidence);
    }
  });

  it('is sure about a request that repeats an idea word for word', async () => {
    const { handler } = require('../src/index.js');
    const call = (functionKey, payload) => handler({ call: { functionKey, payload }, context: {} });
    const r = await call('match', { title: 'Ability to search / filter issues in a team-managed project depending on whether they are on board or backlog' });
    expect(r.matches[0].key).toBe('JRACLOUD-87269');
    expect(r.confidence).toBe('very likely');
  });
});
