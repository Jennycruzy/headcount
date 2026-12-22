import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const yaml = require('yaml');
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const { howCounted, votesNote } = require('../src/engine/demand.js');
const { createGraph, parseComment } = require('../src/engine/graph.js');

const manifest = yaml.parse(fs.readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8'));
const indexSource = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');

async function ready({ graph } = {}) {
  const snapshot = tinySnapshot();
  const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder, graph });
  await t.call('startSample'); await t.queue.idle();
  await t.call('startRecover'); await t.queue.idle();
  t.bySource = (s) => [...t.fake.issues.values()].find((i) => i.props['headcount-source'] && i.props['headcount-source'].key === s);
  t.buildQueue = async () => { await t.call('startQueue'); await t.queue.idle(); return (await t.call('queueList')).cards; };
  t.act = (name, payload = {}, context = { principal: { accountId: 'user-1' } }) => t.engine.actions[name](payload, context);
  return t;
}

describe('the agent and its actions in the manifest', () => {
  const actions = manifest.modules.action;
  const agent = manifest.modules['rovo:agent'][0];
  it('makes every action a GET with every input optional, as the site requires', () => {
    expect(actions.map((a) => a.key).sort()).toEqual(['approve-match', 'demand-shift', 'draft-idea', 'find-repeat-ideas', 'merge-ideas', 'recover-demand', 'which-idea', 'who-is-asking']);
    for (const a of actions) {
      expect(a.actionVerb, a.key).toBe('GET');
      expect(Object.keys(a.inputs).length, a.key).toBeGreaterThan(0);
      for (const [name, input] of Object.entries(a.inputs)) { expect(input.required, `${a.key}.${name}`).toBe(false); expect(input.type).toBe('string'); }
    }
  });
  it('points each action at a function in the one handler file, and exports it', () => {
    for (const a of actions) {
      const fn = manifest.modules.function.find((f) => f.key === a.function);
      expect(fn, a.key).toBeTruthy();
      expect(fn.handler).toMatch(/^index\.[a-zA-Z]+$/);
      expect(indexSource).toContain(`exports.${fn.handler.split('.')[1]} =`);
    }
  });
  it('gives the agent every action, no skills, and a prompt that forces real results and a yes before a write', () => {
    expect([...agent.actions].sort()).toEqual(actions.map((a) => a.key).sort());
    expect(agent.skills).toBeUndefined();
    expect(agent.prompt).toMatch(/Never name an idea, a key, a person or a count that an action did not return/);
    expect(agent.prompt).toMatch(/call which-idea first/);
    for (const w of ['approve-match', 'merge-ideas', 'recover-demand', 'draft-idea']) expect(agent.prompt).toContain(w);
    expect(agent.prompt).toMatch(/Never set confirm yes on your own/);
    expect(agent.conversationStarters.length).toBeGreaterThan(1);
  });
  it('says in each write action\'s description that it needs the person\'s yes', () => {
    for (const k of ['approve-match', 'merge-ideas', 'recover-demand']) expect(actions.find((a) => a.key === k).description).toMatch(/confirm yes/);
  });
  it('sets the Rovo tag for the app', () => {
    expect(manifest.app.rovo.tag).toBeTruthy();
  });
});

describe('the MCP server', () => {
  const mcp = manifest.modules['rovo:mcp'][0];
  const actions = manifest.modules.action;
  it('offers which-idea, who-is-asking and demand-shift, and nothing that writes', () => {
    expect(mcp).toMatchObject({ key: 'headcount-mcp', name: 'Headcount', tools: ['which-idea', 'who-is-asking', 'demand-shift'] });
    for (const tool of mcp.tools) {
      const a = actions.find((x) => x.key === tool);
      expect(a, tool).toBeTruthy();
      expect(a.inputs.confirm, tool).toBeUndefined();
      expect(a.description).not.toMatch(/confirm yes|changes Jira/);
    }
  });
  it('answers an IDE user who pastes a request: the idea, its key, and the people behind it, without opening Jira', async () => {
    const t = await ready();
    const found = await t.act('whichIdea', { requestText: 'Please add PDF export of a board' }, { principal: { accountId: 'dev-1' } });
    expect(found.ok).toBe(true);
    const asked = await t.act('whoIsAsking', { ideaKey: found.matches[0].key }, { principal: { accountId: 'dev-1' } });
    expect(asked).toMatchObject({ ok: true, counted: true, people: found.matches[0].people });
  });
  it('does not change Jira or storage when the three tools run', async () => {
    const t = await ready();
    const before = JSON.stringify(await t.store.list('idea_count'));
    t.fake.clearCalls();
    await t.act('whichIdea', { requestText: 'Dark mode' });
    await t.act('whoIsAsking', { ideaKey: t.bySource('PUB-2').key });
    await t.act('demandShift', { days: '30' });
    expect(t.fake.writes()).toHaveLength(0);
    expect(JSON.stringify(await t.store.list('idea_count'))).toBe(before);
  });
});

describe('who-is-asking', () => {
  it('explains the count in one sentence, so overlapping requests do not look like a wrong sum', async () => {
    const t = await ready();
    const r = await t.act('whoIsAsking', { ideaKey: t.bySource('PUB-1').key });
    expect(r.ownPeople + r.foundPeople).toBe(r.people);
    expect(r.howCounted).toBe(howCounted(r));
    expect(r.votesNote).toBe(votesNote(r.votesNotCounted));
    expect(votesNote(966)).toMatch(/^966 votes .*not added.*does not say who voted/);
    expect(votesNote(0)).toBeNull();
    const four = [114, 2, 1, 1].map((people) => ({ people }));
    expect(howCounted({ people: 261, ownPeople: 148, foundPeople: 113, requests: four })).toBe('261 people in total, each counted once: 148 on the idea itself and 113 more found only through its requests. The requests show 118 people between them; 5 of those are repeats, people who had already asked on the idea or on another request, and are not counted twice.');
    expect(howCounted({ people: 5, ownPeople: 3, foundPeople: 2, requests: [{ people: 2 }] })).toBe('5 people in total, each counted once: 3 on the idea itself and 2 more found only through its requests.');
    expect(howCounted({ people: 1, ownPeople: 1, foundPeople: 0 })).toMatch(/^1 person in total/);
  });
  it('tells the agent to say that sentence and not to do its own sums', () => {
    expect(manifest.modules['rovo:agent'][0].prompt).toMatch(/say its howCounted sentence.*Never subtract or add up the request numbers yourself/);
  });
});

describe('which-idea', () => {
  it('returns the top 3 with a confidence word and the people counted on each idea', async () => {
    const t = await ready();
    const r = await t.act('whichIdea', { requestText: 'Allow exporting a board as pdf' });
    expect(r).toMatchObject({ ok: true, confidence: expect.any(String), noMatch: expect.any(Boolean) });
    expect(r.matches).toHaveLength(3);
    expect(r.matches[0]).toMatchObject({ key: t.bySource('PUB-1').key, title: 'Export boards to PDF', score: expect.any(Number) });
    expect(r.matches[0].people).toBeGreaterThan(0);
  });
  it('reads a request from Jira by its key', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    const pdf = cards.find((c) => c.title.includes('pdf'));
    const r = await t.act('whichIdea', { requestKey: pdf.request });
    expect(r).toMatchObject({ ok: true, request: pdf.request });
    expect(r.matches[0].key).toBe(t.bySource('PUB-1').key);
  });
  it('answers in a sentence when no input is given, or the key is unknown', async () => {
    const t = await ready();
    expect(await t.act('whichIdea', {})).toMatchObject({ ok: false, code: 'empty-request' });
    expect(await t.act('whichIdea', { requestKey: 'HC-99999' })).toMatchObject({ ok: false, code: 'unknown-request', message: expect.stringContaining('HC-99999') });
  });
  it('writes nothing', async () => {
    const t = await ready();
    t.fake.clearCalls();
    await t.act('whichIdea', { requestText: 'Dark theme' });
    expect(t.fake.writes()).toHaveLength(0);
  });
  it('says which project to use when Headcount is set up in more than one, and takes a named project', async () => {
    const t = await ready();
    await t.store.set('settings', 'project:OTHER', { mode: 'sample', project: 'OTHER' });
    const r = await t.act('whichIdea', { requestText: 'Dark theme' });
    expect(r).toMatchObject({ ok: false, code: 'which-project', projects: ['HC', 'OTHER'] });
    expect(await t.act('whichIdea', { requestText: 'Dark theme', project: 'hc' })).toMatchObject({ ok: true });
  });
  it('says there are no ideas yet when Headcount is not set up (H004)', async () => {
    const t = harness({ snapshot: tinySnapshot(), vectors: {}, embedder: fakeEmbedder });
    expect(await t.engine.actions.whichIdea({ requestText: 'x' }, {})).toMatchObject({ ok: false, code: 'H004' });
  });
});

describe('who-is-asking', () => {
  it('returns the people count and the requests behind an idea, from the stored count', async () => {
    const t = await ready();
    const idea = t.bySource('PUB-1').key;
    const r = await t.act('whoIsAsking', { ideaKey: idea });
    expect(r).toMatchObject({ ok: true, counted: true, idea, title: 'Export boards to PDF' });
    const counts = (await t.call('counts')).ideas.find((i) => i.key === idea);
    expect(r.people).toBe(counts.people);
    expect(r.requests.length).toBe(counts.closed);
    expect(r.people_list.length).toBeGreaterThan(0);
  });
  it('is plain about an idea that is not counted, and about a missing key', async () => {
    const t = await ready();
    expect(await t.act('whoIsAsking', { ideaKey: 'HC-9999' })).toMatchObject({ ok: true, counted: false });
    expect(await t.act('whoIsAsking', {})).toMatchObject({ ok: false, code: 'empty-idea' });
  });
});

describe('what the agent says next', () => {
  const prompt = manifest.modules['rovo:agent'][0].prompt;
  it('offers to count the request after naming an idea, and approves only after a yes', () => {
    expect(prompt).toMatch(/Shall I count this request toward HD-33\? Say yes to approve\./);
    expect(prompt).toMatch(/On a yes, call approve-match with the request key, the idea key and confirm yes/);
  });
  it('tells a person with no request key how to get one, and offers draft-idea when nothing fits', () => {
    expect(prompt).toMatch(/typed in chat and has no key.*approve-match with requestText.*creates the request in Jira/s);
    expect(prompt).toMatch(/no match, offer draft-idea/);
  });
  it('never turns a total into a gain', () => {
    expect(prompt).toMatch(/peopleNow is the idea's whole count, never a gain/);
    expect(prompt).toMatch(/now asked by 89 people, up from place 12 to place 3/);
  });
});

describe('demand-shift and find-repeat-ideas', () => {
  it('reports what was approved in the last days, the last Recover and what still waits', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    const pdf = cards.find((c) => c.title.includes('pdf'));
    await t.call('approve', { request: pdf.request, idea: t.bySource('PUB-1').key });
    const r = await t.act('demandShift', { days: '7' });
    expect(r).toMatchObject({ ok: true, days: 7, approvedRequests: 1, stillUnmatched: 2 });
    expect(r.ideasGained[0]).toMatchObject({ idea: t.bySource('PUB-1').key, title: 'Export boards to PDF', requests: 1 });
    expect(r.lastRecover).toMatchObject({ finished: expect.any(String) });
  });
  it('counts open requests that nobody has opened in the queue yet, and never calls that empty', async () => {
    const t = await ready();
    expect(await t.store.list('match')).toHaveLength(0);
    const before = (await t.act('demandShift', {})).stillUnmatched;
    expect(before).toBeGreaterThan(0);
    expect(await t.buildQueue()).toHaveLength(before);
    expect((await t.act('demandShift', {})).stillUnmatched).toBe(before);
  });
  it('gives the same totals after a second Recover', async () => {
    const t = await ready();
    const first = (await t.act('demandShift', {})).lastRecover;
    expect(first.requestsCounted).toBeGreaterThan(0);
    expect(first.peopleFound).toBeGreaterThan(0);
    await t.call('startRecover'); await t.queue.idle();
    const { finished, ...again } = (await t.act('demandShift', {})).lastRecover;
    const { finished: _, ...was } = first;
    expect(again).toEqual(was);
  });
  it('keeps other projects out, leaves the number out when Jira cannot say, and orders ties by the keys it is given', async () => {
    const { demandShift } = require('../src/engine/demand.js');
    const { createMemoryStore } = require('../src/engine/store.js');
    const store = createMemoryStore();
    const now = () => '2026-12-16T12:00:00.000Z';
    const rec = (idea, own, n, requests) => ({ idea, ownPeople: own, people: Array.from({ length: n }, (_, i) => `${idea}-p${i}`), requests });
    for (const r of [rec('AB-1', 5, 5, []), rec('AB-2', 1, 5, ['AB-9', 'AB-8']), rec('AB-3', 3, 3, ['AB-9']), rec('ABC-1', 1, 90, ['ABC-9'])]) await store.set('idea_count', r.idea, r);
    await store.set('match', 'ABC-7', { request: 'ABC-7', project: 'ABC', state: 'proposed' });
    await store.set('recover_run', 'a', { id: 'a', projects: ['AB'], finished: '2026-12-15T00:00:00.000Z' });
    await store.set('recover_run', 'b', { id: 'b', projects: ['ABC'], finished: '2026-12-16T00:00:00.000Z' });
    const ask = (over) => demandShift({ store, now, project: 'AB', projects: ['AB'], ...over });
    const r = await ask();
    expect(r).toMatchObject({ stillUnmatched: 0, lastRecover: { finished: '2026-12-15T00:00:00.000Z', requestsCounted: 2, peopleFound: 4 } });
    expect(r.lastRecover.climbers.map((c) => [c.idea, c.placeFrom, c.placeTo])).toEqual([['AB-2', 3, 2]]);
    const flipped = await ask({ tie: (k) => ({ 'AB-1': 'Z', 'AB-2': 'A' })[k] || k });
    expect(flipped.lastRecover.climbers[0]).toMatchObject({ idea: 'AB-2', placeTo: 1 });
    expect((await ask({ waiting: async () => { throw new Error('Jira is down'); } })).stillUnmatched).toBeNull();
  });
  it('gives each climber its whole count and its places, never a bare number that reads as a gain', async () => {
    const t = await ready();
    const r = await t.act('demandShift', {});
    const climbers = r.lastRecover.climbers;
    expect(climbers.length).toBeGreaterThan(0);
    // an idea that fell or stayed is not a climber
    expect(climbers.every((c) => c.placeFrom > c.placeTo)).toBe(true);
    for (const c of climbers) {
      expect(c).not.toHaveProperty('people');
      expect(c.peopleNow).toBeGreaterThan(0);
      expect(c.placeTo).toBeLessThan(c.placeFrom);
      expect(c.says).toContain(`now asked by ${c.peopleNow} ${c.peopleNow === 1 ? 'person' : 'people'}, up from place ${c.placeFrom} to place ${c.placeTo}`);
      // "+" never appears, and "found" appears only for the number this Recover added
      expect(c.says).not.toMatch(/\+\d/);
      if (c.peopleAdded) expect(c.says).toContain(`${c.peopleAdded} of them found through its requests`);
      expect(c.peopleAdded).toBeLessThanOrEqual(c.peopleNow);
    }
  });
  it('words a climber with no increase as a place, not a gain', () => {
    const { climber } = require('../src/engine/demand.js');
    expect(climber({ idea: 'HC-1', from: 4, to: 4, peopleNow: 7, added: 0 }, 'T').says).toBe('HC-1 T: now asked by 7 people, now at place 4.');
    expect(climber({ idea: 'HC-1', from: 4, to: 2, people: 1 }, null).says).toBe('HC-1: now asked by 1 person, up from place 4 to place 2.');
  });
  it('uses a week when no days are given, and caps absurd values', async () => {
    const t = await ready();
    expect((await t.act('demandShift', {})).days).toBe(7);
    expect((await t.act('demandShift', { days: '9999' })).days).toBe(90);
    expect((await t.act('demandShift', { days: 'abc' })).days).toBe(7);
  });
  it('lists idea pairs that read almost the same, and nothing when there are none', async () => {
    const t = await ready();
    const r = await t.act('findRepeatIdeas', {});
    expect(r).toMatchObject({ ok: true, found: 0, pairs: [] });
    const twinSnapshot = tinySnapshot();
    twinSnapshot.ideas.push({ ...twinSnapshot.ideas[0], key: 'PUB-4', requests: [] });
    const twin = harness({ snapshot: twinSnapshot, vectors: tinyVectors(twinSnapshot), embedder: fakeEmbedder });
    await twin.call('startSample'); await twin.queue.idle();
    const pairs = await twin.engine.actions.findRepeatIdeas({}, {});
    expect(pairs).toMatchObject({ ok: true, found: 1 });
    expect(pairs.pairs[0]).toMatchObject({ similarity: 1, a: { title: 'Export boards to PDF' }, b: { title: 'Export boards to PDF' } });
  });
});

describe('write actions ask for a yes first', () => {
  it('approve-match changes nothing without confirm yes', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    const pdf = cards.find((c) => c.title.includes('pdf'));
    t.fake.clearCalls();
    for (const confirm of [undefined, '', 'no', 'maybe', 'yes please']) {
      const r = await t.act('approveMatch', { requestKey: pdf.request, ideaKey: t.bySource('PUB-1').key, confirm });
      expect(r).toMatchObject({ ok: false, code: 'needs-confirm', message: expect.stringContaining('yes') });
    }
    expect(t.fake.writes()).toHaveLength(0);
    expect((await t.call('queueList')).cards.some((c) => c.request === pdf.request)).toBe(true);
  });
  it('approve-match with a yes links the request, counts it, and leaves the note that the graph trigger reads', async () => {
    const t = await ready({ graph: createGraph({ graph: { setObjects: async () => ({ success: true }) }, kv: { get: async () => 'conn', set: async () => {}, delete: async () => {} } }) });
    const cards = await t.buildQueue();
    const pdf = cards.find((c) => c.title.includes('pdf'));
    const idea = t.bySource('PUB-1').key;
    const before = (await t.call('counts')).ideas.find((i) => i.key === idea).people;
    const r = await t.act('approveMatch', { requestKey: pdf.request, ideaKey: idea, confirm: 'YES' });
    expect(r).toMatchObject({ ok: true, idea, graph: { ok: true, via: 'comment' } });
    expect(r.people).toBeGreaterThanOrEqual(before);
    const note = t.fake.issues.get(pdf.request).fields.comment.comments.map((c) => parseComment(c.body)).filter(Boolean);
    expect(note).toEqual([{ idea, title: 'Export boards to PDF', people: r.people }]);
    // the note does not add the approver to the request's people
    expect((await t.call('counts')).ideas.find((i) => i.key === idea).people).toBe(r.people);
  });
  it('approve-match asks for both keys, and says when the request has no card', async () => {
    const t = await ready();
    expect(await t.act('approveMatch', { confirm: 'yes' })).toMatchObject({ ok: false, code: 'empty-request' });
    const r = await t.act('approveMatch', { requestKey: 'HC-1', ideaKey: 'HC-2', confirm: 'yes' });
    expect(r).toMatchObject({ ok: false, code: 'not-in-queue', message: expect.stringContaining('HC-1 is not in the morning queue') });
    expect(r.message).toMatch(/Open the Morning queue.*give the request text/);
  });
  it('a request typed in chat with no key is created in Jira, then counted toward the idea, only after a yes', async () => {
    const t = await ready();
    const idea = t.bySource('PUB-1').key;
    const words = 'Export my boards as a PDF file\nOur managers want a printable copy of every board.';
    const issuesBefore = t.fake.issues.size;
    const noYes = await t.act('approveMatch', { requestText: words, ideaKey: idea });
    expect(noYes).toMatchObject({ ok: false, code: 'needs-confirm' });
    expect(t.fake.issues.size).toBe(issuesBefore);
    const before = (await t.call('counts')).ideas.find((i) => i.key === idea).people;
    const r = await t.act('approveMatch', { requestText: words, ideaKey: idea, confirm: 'yes' });
    expect(r).toMatchObject({ ok: true, created: true, idea, request: expect.stringMatching(/^HC-\d+$/) });
    expect(t.fake.issues.size).toBe(issuesBefore + 1);
    const made = t.fake.issues.get(r.request);
    expect(made.fields.summary).toBe('Export my boards as a PDF file');
    expect(made.fields.labels).toContain('headcount-request');
    expect(r.people).toBeGreaterThan(before);
    expect((await t.call('counts')).ideas.find((i) => i.key === idea).people).toBe(r.people);
    expect(await t.store.get('match', r.request)).toMatchObject({ state: 'approved', idea });
  });
  it('a typed request needs words and a real idea, and creates nothing otherwise', async () => {
    const t = await ready();
    const idea = t.bySource('PUB-1').key;
    const n = t.fake.issues.size;
    expect(await t.act('approveMatch', { confirm: 'yes', ideaKey: idea })).toMatchObject({ ok: false, code: 'empty-request' });
    expect(await t.act('approveMatch', { confirm: 'yes', requestText: 'Something' })).toMatchObject({ ok: false, code: 'empty-idea' });
    expect(await t.act('approveMatch', { confirm: 'yes', requestText: 'Something', ideaKey: 'HC-99999' })).toMatchObject({ ok: false, code: 'unknown-idea' });
    expect(await t.act('approveMatch', { confirm: 'yes', requestText: '   \n ', ideaKey: idea })).toMatchObject({ ok: false, code: 'empty-request' });
    expect(t.fake.issues.size).toBe(n);
  });
  it('recover-demand starts nothing without confirm yes, and starts a Recover with it', async () => {
    const t = await ready();
    const jobsBefore = (await t.store.list('job')).length;
    expect(await t.act('recoverDemand', {})).toMatchObject({ ok: false, code: 'needs-confirm' });
    expect((await t.store.list('job')).length).toBe(jobsBefore);
    const r = await t.act('recoverDemand', { confirm: 'yes' });
    expect(r).toMatchObject({ ok: true, job: { kind: 'recover', state: 'queued' } });
    await t.queue.idle();
  });
  it('draft-idea shows the draft without a yes, creates the idea with one', async () => {
    const t = await ready();
    const cards = await t.buildQueue();
    const quantum = cards.find((c) => c.title.includes('Quantum'));
    t.fake.clearCalls();
    const draft = await t.act('draftIdea', { requestKey: quantum.request });
    expect(draft).toMatchObject({ ok: true, created: false, draft: 'Quantum computing integration' });
    expect(t.fake.writes()).toHaveLength(0);
    const made = await t.act('draftIdea', { requestKey: quantum.request, title: 'Quantum integrations', confirm: 'yes' });
    expect(made).toMatchObject({ ok: true, idea: expect.any(String) });
    expect(t.fake.writes().length).toBeGreaterThan(0);
  });
  it('draft-idea names the queue when the request is not in it', async () => {
    const t = await ready();
    expect(await t.act('draftIdea', { requestKey: 'HC-1' })).toMatchObject({ ok: false, code: 'unknown-request' });
    expect(await t.act('draftIdea', {})).toMatchObject({ ok: false, code: 'unknown-request' });
  });
});
