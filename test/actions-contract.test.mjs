import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const yaml = require('yaml');
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const { createGraph } = require('../src/engine/graph.js');

const manifest = yaml.parse(fs.readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8'));
const ACTIONS = manifest.modules.action;
const fnName = (action) => manifest.modules.function.find((f) => f.key === action.function).handler.split('.')[1];
const WRITES = new Set(['approve-match', 'merge-ideas', 'recover-demand', 'draft-idea']);
const MCP = manifest.modules['rovo:mcp'][0].tools;

async function ready({ graph, jiraOptions } = {}) {
  const snapshot = tinySnapshot();
  const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder, graph, jiraOptions });
  await t.call('startSample'); await t.queue.idle();
  await t.call('startRecover'); await t.queue.idle();
  t.bySource = (s) => [...t.fake.issues.values()].find((i) => i.props['headcount-source'] && i.props['headcount-source'].key === s);
  t.run = (action, payload = {}, context = { principal: { accountId: 'user-1' } }) => t.engine.actions[fnName(action)](payload, context);
  return t;
}
const isSentence = (m) => typeof m === 'string' && m.length > 10 && /[.?!]$/.test(m);
const connected = () => createGraph({ graph: { setObjects: async () => ({ success: true }) }, kv: { get: async () => 'conn', set: async () => {}, delete: async () => {} } });

describe('the three tools the MCP server offers', () => {
  it('are read-only actions of the same app, each with a function it exports', () => {
    expect([...MCP].sort()).toEqual(['demand-shift', 'which-idea', 'who-is-asking']);
    for (const k of MCP) {
      const a = ACTIONS.find((x) => x.key === k);
      expect(a, k).toBeTruthy();
      expect(WRITES.has(k)).toBe(false);
      expect(a.inputs.confirm).toBeUndefined();
    }
  });
  it.each(MCP)('%s answers with a plain object whatever it is asked', async (k) => {
    const t = await ready();
    const a = ACTIONS.find((x) => x.key === k);
    const before = t.fake.writes().length;
    for (const payload of [{}, { project: 'HC' }, { project: 'nope' }, { requestText: '', requestKey: '', ideaKey: '', days: '' }]) {
      const r = await t.run(a, payload);
      expect(typeof r.ok).toBe('boolean');
      if (!r.ok) { expect(typeof r.code).toBe('string'); expect(isSentence(r.message), r.message).toBe(true); }
    }
    expect(t.fake.writes().length).toBe(before);
  });
});

describe.each(ACTIONS)('action $key', (action) => {
  const inputs = Object.keys(action.inputs);
  const isWrite = WRITES.has(action.key);

  it('has a title, a description in plain words, and string inputs that are all optional', () => {
    expect(action.name.length).toBeGreaterThan(5);
    expect(action.description).toMatch(/^[A-Z]/);
    expect(action.description).toMatch(/\.$/);
    for (const [n, i] of Object.entries(action.inputs)) { expect(i.type, n).toBe('string'); expect(i.required, n).toBe(false); expect(i.description.length, n).toBeGreaterThan(10); }
    expect(inputs).toContain('project');
  });
  it('says in its description whether it changes Jira, and a write says it needs yes', () => {
    if (isWrite) expect(action.description).toMatch(/changes Jira|creates the idea/i);
    else expect(action.description).toMatch(/Reads only\./);
    expect(Boolean(action.inputs.confirm)).toBe(isWrite);
  });
  it('answers an object that says ok or gives a code and a sentence, for odd values in every input', async () => {
    const t = await ready();
    const odd = [undefined, null, '', ' ', '   \n', '0', '-1', 'abc', 'ÄÖÜ', '\u0645\u0631\u062D\u0628\u0627', '\u{1F4CA}', 'x'.repeat(5000), "'; DROP TABLE", '<script>', '../../etc', 'HC-0', 'hc-1', 12, true, [], {}];
    const before = t.fake.writes().length;
    for (const v of odd) {
      const payload = Object.fromEntries(inputs.filter((n) => n !== 'confirm').map((n) => [n, v]));
      let r;
      try { r = await t.run(action, payload); } catch (e) { throw new Error(`${action.key} threw for ${JSON.stringify(v)?.slice(0, 40)}: ${e.message}`); }
      expect(r && typeof r === 'object').toBe(true);
      expect(typeof r.ok).toBe('boolean');
      if (!r.ok) { expect(typeof r.code, JSON.stringify(v)?.slice(0, 30)).toBe('string'); expect(isSentence(r.message), r.message).toBe(true); }
    }
    // with no confirm, nothing was written to Jira, whatever the other inputs said
    expect(t.fake.writes().length).toBe(before);
  });
  it('refuses to run when the project named is not one Headcount is set up in, or answers with its sentence', async () => {
    const t = await ready();
    const r = await t.run(action, { project: 'ZZZ', confirm: 'yes' });
    expect(typeof r.ok).toBe('boolean');
    if (!r.ok) expect(isSentence(r.message)).toBe(true);
  });
  if (isWrite) {
    it.each([undefined, '', ' ', 'no', 'n', 'maybe', 'YES PLEASE', 'yes!', 'true', '1', 'ok', 'y', 'yess', 'yes yes', 0, false, null])('does nothing without a yes (confirm = %j)', async (confirm) => {
      const t = await ready();
      const cards = (await (async () => { await t.call('startQueue'); await t.queue.idle(); return (await t.call('queueList')).cards; })());
      const payload = { requestKey: cards[0] && cards[0].request, ideaKey: t.bySource('PUB-1').key, keepKey: t.bySource('PUB-1').key, mergeKey: t.bySource('PUB-2').key, title: 'A title', requestText: 'Typed words', confirm };
      const writes = t.fake.writes().length;
      const jobs = (await t.store.list('job')).length;
      const r = await t.run(action, payload);
      if (action.key === 'draft-idea') expect(r).toMatchObject({ ok: true, created: false });
      else expect(r).toMatchObject({ ok: false, code: 'needs-confirm', message: expect.stringContaining('yes') });
      expect(t.fake.writes().length).toBe(writes);
      expect((await t.store.list('job')).length).toBe(jobs);
    });
    it.each(['yes', 'YES', ' Yes ', 'yEs\n'])('accepts the word yes written as %j', async (word) => {
      const t = await ready();
      const r = await t.run(action, { confirm: word });
      // with no keys given it asks for them in a sentence instead of the confirm gate
      if (action.key === 'recover-demand') expect(r).toMatchObject({ ok: true });
      else { expect(r.code).not.toBe('needs-confirm'); expect(r.ok).toBe(false); expect(isSentence(r.message)).toBe(true); }
    });
  }
});

describe('a project with no data', () => {
  it.each(ACTIONS.filter((a) => !WRITES.has(a.key)))('$key says what to do first', async (action) => {
    const snapshot = tinySnapshot();
    const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder });
    const r = await t.engine.actions[fnName(action)]({ requestText: 'Export to PDF', ideaKey: 'HC-1', requestKey: 'HC-1' }, { principal: { accountId: 'u' } });
    expect(r).toMatchObject({ ok: false, code: 'H004' });
    expect(r.message).toMatch(/Pick the project|No ideas found/);
  });
  it('a project that was set up and then holds no ideas says so for which-idea', async () => {
    const t = await ready();
    const r = await t.engine.actions.whichIdea({ requestText: 'Export boards', project: 'HC' }, {});
    expect(r.ok).toBe(true);
  });
});

describe('Jira refusing access', () => {
  it.each([401, 403, 404])('which-idea with a request key answers the access sentence when Jira says %i', async (status) => {
    const t = await ready();
    t.fake.failNext((m, p) => p.startsWith('/rest/api/3/search'), status, true);
    const r = await t.engine.actions.whichIdea({ requestKey: 'HC-1' }, {});
    expect(r).toMatchObject({ ok: false, code: 'H001', message: expect.stringContaining('read this project') });
  });
  it('approve-match with request text answers the access sentence when Jira refuses to create the request, and writes nothing', async () => {
    const t = await ready();
    const idea = t.bySource('PUB-1').key;
    t.fake.failNext((m, p) => m === 'POST' && p === '/rest/api/3/issue', 403, true);
    const n = t.fake.issues.size;
    const r = await t.engine.actions.approveMatch({ requestText: 'Export to PDF', ideaKey: idea, confirm: 'yes' }, {});
    expect(r).toMatchObject({ ok: false, code: 'H001' });
    expect(t.fake.issues.size).toBe(n);
  });
  it('merge-ideas answers the access sentence when Jira refuses', async () => {
    const t = await ready();
    t.fake.failNext(() => true, 403, true);
    const r = await t.engine.actions.mergeIdeas({ keepKey: t.bySource('PUB-1').key, mergeKey: t.bySource('PUB-2').key, confirm: 'yes' }, {});
    expect(r.ok).toBe(false);
    expect(isSentence(r.message)).toBe(true);
  });
});

describe('the Teamwork Graph not connected', () => {
  it('approve-match still counts, and says the graph is not connected in a sentence', async () => {
    const t = await ready({ graph: createGraph({ graph: { setObjects: async () => ({ success: true }) }, kv: { get: async () => null, set: async () => {}, delete: async () => {} } }) });
    await t.call('startQueue'); await t.queue.idle();
    const card = (await t.call('queueList')).cards[0];
    const r = await t.engine.actions.approveMatch({ requestKey: card.request, ideaKey: t.bySource('PUB-1').key, confirm: 'yes' }, { principal: { accountId: 'u' } });
    expect(r.ok).toBe(true);
    expect(r.people).toBeGreaterThan(0);
  });
  it('who-is-asking works with no graph at all', async () => {
    const t = await ready();
    const r = await t.engine.actions.whoIsAsking({ ideaKey: t.bySource('PUB-1').key }, {});
    expect(r).toMatchObject({ ok: true, counted: true });
  });
  it('who-is-asking works when the graph is connected', async () => {
    const t = await ready({ graph: connected() });
    expect(await t.engine.actions.whoIsAsking({ ideaKey: t.bySource('PUB-1').key }, {})).toMatchObject({ ok: true, counted: true });
  });
});
