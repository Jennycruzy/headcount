import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const yaml = require('yaml');
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const { createEngine } = require('../src/engine/engine.js');
const { createMemoryStore } = require('../src/engine/store.js');
const { peopleAskingValues, peopleStatus, topIdeas, DEMAND_JQL, JQL_ALIAS } = require('../src/engine/field.js');
const { toProperty } = require('../src/engine/counting.js');
const { macroView, validProjectKey, rowCount, screenFor, tableNote, adminLine } = await import('../static/headcount-ui/src/logic.ts');

const manifest = yaml.parse(fs.readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8'));
const index = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');

describe('the search index on the count property', () => {
  const mod = manifest.modules['jira:entityProperty'][0];
  it('indexes the people number of the property Recover writes, under a name JQL can use', () => {
    expect(mod).toMatchObject({ entityType: 'issue', propertyKey: 'headcount', values: [{ path: 'people', type: 'number', searchAlias: 'headcountPeople' }] });
  });
  it('indexes a path the property really has, and it is a number', () => {
    const prop = toProperty({ people: ['a', 'b', 'c'], votesOnClosed: 1, votesOnLinked: 0, ownPeople: 1, closedRequests: 2, linkedRequests: 0, updated: 'x' });
    expect(prop.people).toBe(3);
    expect(typeof prop[mod.values[0].path]).toBe('number');
  });
  it('shows the JQL that uses the alias, and the alias is the one in the manifest', () => {
    expect(DEMAND_JQL).toBe('headcountPeople > 10 ORDER BY headcountPeople DESC');
    expect(JQL_ALIAS).toBe(mod.values[0].searchAlias);
    expect(DEMAND_JQL.split(JQL_ALIAS).length - 1).toBe(2);
  });
});

describe('the People asking field', () => {
  const field = manifest.modules['jira:customField'][0];
  it('is a read-only number whose value function is exported from the one handler file', () => {
    expect(field).toMatchObject({ key: 'people-asking', name: 'People asking', type: 'number', readOnly: true });
    const fn = manifest.modules.function.find((f) => f.key === field.view.value.function);
    expect(fn.handler).toBe('index.peopleAsking');
    expect(index).toContain('exports.peopleAsking =');
  });
  it('answers one value per issue, in the order Jira sent them', async () => {
    const props = { 10: { people: 44 }, 11: { people: 0 }, 12: null, 13: { people: 'x' }, 14: { people: -2 } };
    const out = await peopleAskingValues({ field: { id: 'f' }, issues: [10, 11, 12, 13, 14, 15].map((id) => ({ id })) }, async (id) => props[id] ?? null);
    expect(out).toEqual([44, 0, null, null, null, null]);
  });
  it('reads the property Recover writes, by its name', async () => {
    const asked = [];
    await peopleAskingValues({ issues: [{ id: '7' }] }, async (id, name) => { asked.push([id, name]); return null; });
    expect(asked).toEqual([['7', 'headcount']]);
  });
  it('gives an empty value, not an error, when one read fails or the input is odd', async () => {
    expect(await peopleAskingValues({ issues: [{ id: 1 }, { id: 2 }] }, async (id) => { if (id === '1') throw new Error('429'); return { people: 5 }; })).toEqual([null, 5]);
    for (const arg of [undefined, null, {}, { issues: 'nope' }, { issues: [] }]) expect(await peopleAskingValues(arg, async () => ({ people: 1 }))).toEqual([]);
  });
  it('shows the number beside Headcount on an idea, and nothing when there is no count', async () => {
    const at = (value) => peopleStatus({ extension: { issue: { id: '7' } } }, async () => value);
    expect(await at({ people: 261 })).toEqual({ status: { type: 'lozenge', value: { label: '261 people', type: 'inprogress' } } });
    expect((await at({ people: 1 })).status.value.label).toBe('1 person');
    expect((await at({ people: 0 })).status.value.label).toBe('0 people');
    expect(await at(null)).toEqual({});
    expect(await peopleStatus(undefined, async () => ({ people: 1 }))).toEqual({});
    expect(await peopleStatus({ extension: { issue: { id: '7' } } }, async () => { throw new Error('429'); })).toEqual({});
  });
  it('keeps order across many issues', async () => {
    const issues = Array.from({ length: 200 }, (_, i) => ({ id: String(i) }));
    const out = await peopleAskingValues({ issues }, async (id) => { await new Promise((r) => setTimeout(r, Number(id) % 3)); return { people: Number(id) }; });
    expect(out).toEqual(issues.map((i) => Number(i.id)));
  });
});

describe('the top demand table', () => {
  const counted = (key, people, closed = 0, linked = 0) => ({ key, fields: { summary: `Title ${key}` }, properties: { headcount: { people, sources: { idea: 0, closed_requests: closed, linked_requests: linked } } } });
  const reader = (issues, extra = {}) => ({ search: async () => ({ issues, truncated: false }), count: async () => { throw new Error('not needed'); }, ...extra });
  it('ranks by people, then requests, then key', async () => {
    const issues = [counted('HC-2', 5, 1), counted('HC-10', 5, 1), counted('HC-3', 9), counted('HC-4', 5, 2, 1)];
    const { rows, total } = await topIdeas({ jira: reader(issues), project: 'HC' });
    expect(rows.map((r) => r.key)).toEqual(['HC-3', 'HC-4', 'HC-2', 'HC-10']);
    expect(total).toBe(4);
    expect(rows[1]).toEqual({ key: 'HC-4', title: 'Title HC-4', people: 5, requests: 3 });
  });
  it('limits rows to 1..25, defaulting to 10 for anything that is not a number', async () => {
    const jira = reader(Array.from({ length: 40 }, (_, i) => counted(`HC-${i + 1}`, i + 1)));
    const seen = [];
    for (const limit of [undefined, 'abc', 0, -3, 3, '7', 500, 2.9]) seen.push((await topIdeas({ jira, project: 'HC', limit })).rows.length);
    expect(seen).toEqual([10, 10, 10, 10, 3, 7, 25, 2]);
  });
  it('skips broken counts and is empty for a project with none', async () => {
    const issues = [{ key: 'HC-1', fields: { summary: 'a' } }, { key: 'HC-2', fields: { summary: 'b' }, properties: { headcount: { people: 'x' } } }];
    expect(await topIdeas({ jira: reader(issues), project: 'HC' })).toEqual({ total: 0, rows: [] });
  });
  it('reads one page of a big backlog and takes the total from Jira', async () => {
    const jira = reader(Array.from({ length: 100 }, (_, i) => counted(`HC-${i + 1}`, 500 - i)), { count: async () => 4321 });
    const all = jira.search; jira.search = async (q) => { expect(q.limit).toBe(100); return { ...(await all(q)), truncated: true }; };
    expect(await topIdeas({ jira, project: 'HC' })).toMatchObject({ total: 4321 });
  });
});

async function ready() {
  const snapshot = tinySnapshot();
  const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder });
  await t.call('startSample'); await t.queue.idle();
  await t.call('startRecover'); await t.queue.idle();
  return t;
}

describe('the macro and the admin page through the engine', () => {
  it('lists the counted ideas of the project with their titles, from any page', async () => {
    const t = await ready();
    const r = await t.engine.resolvers.topDemand({ limit: '2' }, {});
    expect(r).toMatchObject({ ok: true, project: 'HC' });
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0].people).toBeGreaterThanOrEqual(r.rows[1].people);
    expect(r.rows[0].title).toEqual(expect.any(String));
    expect(r.total).toBeGreaterThanOrEqual(2);
  });
  it('accepts the project in lower case and says when nothing is counted there', async () => {
    const t = await ready();
    expect(await t.engine.resolvers.topDemand({ project: 'hc' }, {})).toMatchObject({ ok: true, project: 'HC' });
    expect(await t.engine.resolvers.topDemand({ project: 'NOPE' }, {})).toMatchObject({ ok: false, code: 'unread-project' });
    expect(await t.engine.resolvers.topDemand({ project: 'HC" OR key = "X-1' }, {})).toMatchObject({ ok: false, code: 'unread-project' });
  });
  it('says what to do when Headcount has never been set up', async () => {
    const snapshot = tinySnapshot();
    const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder });
    expect(await t.engine.resolvers.topDemand({}, {})).toMatchObject({ ok: false, code: 'not-counted' });
  });
  it('draws the same table in Confluence, where the app has its own empty storage', async () => {
    const t = await ready();
    const here = await t.engine.resolvers.topDemand({ project: 'HC' }, {});
    expect(here.rows.length).toBeGreaterThan(0);
    const confluence = createEngine({ jira: t.jira, store: createMemoryStore(), queue: t.queue, embedder: async () => fakeEmbedder, snapshot: tinySnapshot(), vectors: tinyVectors(tinySnapshot()) });
    expect(await confluence.resolvers.topDemand({ project: 'HC' }, {})).toEqual(here);
    expect(await confluence.resolvers.topDemand({}, {})).toEqual(here);
  });
  it('names the projects to choose from when more than one is counted', async () => {
    const t = await ready();
    const other = t.fake.addIssue('ZZ', { summary: 'Another idea', issuetype: 'Task' });
    other.props.headcount = { people: 1, sources: {} };
    expect(await t.engine.resolvers.topDemand({}, {})).toMatchObject({ ok: false, code: 'which-project', projects: ['HC', 'ZZ'] });
  });
  it('gives the admin the projects, the graph state and the JQL, and the project Settings the same JQL', async () => {
    const t = await ready();
    await t.call('saveSettings', { weeklySpace: 'PROD' });
    const a = await t.engine.resolvers.adminOverview({}, {});
    expect(a).toMatchObject({ ok: true, graphConnected: false, jql: DEMAND_JQL });
    expect(a.projects).toEqual([{ project: 'HC', mode: 'sample', weeklySpace: 'PROD', lastWeekly: null }]);
    expect((await t.call('getSettings')).jql).toBe(DEMAND_JQL);
  });
});

describe('the modules in the manifest', () => {
  it('has the admin page and the macro on the shared screen and resolver', () => {
    expect(manifest.modules['jira:adminPage'][0]).toMatchObject({ resource: 'main', resolver: { function: 'resolver-fn' }, title: 'Headcount' });
    const macro = manifest.modules.macro[0];
    expect(macro).toMatchObject({ key: 'top-demand-macro', resource: 'main', resolver: { function: 'resolver-fn' }, config: { resource: 'main' } });
    expect(macro.config.parameters.map((p) => p.identifier)).toEqual(['project', 'count']);
    for (const p of macro.config.parameters) expect(p.identifier).toMatch(/^[A-Za-z][A-Za-z0-9_-]*$/);
  });
  it('adds no permission for any of them', () => {
    expect(manifest.permissions.scopes).toHaveLength(12);
  });
  it('has no skill module, because an agent that lists skills answered nothing on the real site', () => {
    expect(manifest.modules['rovo:skill']).toBeUndefined();
    expect(manifest.modules['rovo:agent'][0].skills).toBeUndefined();
  });
});

describe('screen choices', () => {
  it('picks the screen from the module the app is open in', () => {
    expect(screenFor({ type: 'jira:issueContext', issue: { key: 'HC-1' } })).toBe('panel');
    expect(screenFor({ type: 'jira:issueContext' })).toBe('project');
    expect(screenFor({ type: 'jira:adminPage' })).toBe('admin');
    expect(screenFor({ type: 'macro' })).toBe('macro');
    expect(screenFor({ type: 'jira:projectPage' })).toBe('project');
    expect(screenFor(undefined)).toBe('project');
  });
  it('reads the macro settings: project upper-cased, rows from 1 to 25, the settings box while configuring', () => {
    expect(macroView({ config: { project: ' hc ', count: '5' } })).toEqual({ mode: 'table', project: 'HC', limit: 5 });
    expect(macroView({ config: {} })).toEqual({ mode: 'table', project: '', limit: 10 });
    expect(macroView({})).toEqual({ mode: 'table', project: '', limit: 10 });
    expect(macroView({ config: { project: 7, count: '99' } })).toEqual({ mode: 'table', project: '', limit: 25 });
    expect(macroView({ macro: { isConfiguring: true, isInserting: true }, config: { count: 'abc' } })).toEqual({ mode: 'config', project: '', limit: 10 });
    expect(macroView({ macro: { isConfiguring: false }, config: { project: 'hd' } })).toEqual({ mode: 'table', project: 'HD', limit: 10 });
    expect(macroView({ macro: null, config: null }).mode).toBe('table');
  });
  it('accepts a project key only as Jira writes it, or nothing', () => {
    for (const ok of ['', 'HC', 'JRACLOUD', 'A1', 'AB_2']) expect(validProjectKey(ok), ok).toBe(true);
    for (const bad of ['h', '1AB', 'HC-1', 'has space', 'TOOLONGKEY123', 'é1']) expect(validProjectKey(bad), bad).toBe(false);
    expect(rowCount('')).toBe(10); expect(rowCount('0')).toBe(10); expect(rowCount('40')).toBe(25); expect(rowCount('3')).toBe(3);
  });
  it('words the note under the table and each admin row', () => {
    expect(tableNote(10, 302)).toBe('Showing the top 10 of 302 counted ideas.');
    expect(tableNote(1, 1)).toBe('1 counted idea.');
    expect(tableNote(4, 4)).toBe('4 counted ideas.');
    expect(adminLine({ mode: 'own', weeklySpace: '', lastWeekly: null })).toEqual({ counting: 'Its own backlog', weekly: 'No space chosen' });
    expect(adminLine({ mode: 'sample', weeklySpace: 'PROD', lastWeekly: null }).weekly).toBe('Space PROD, no page yet');
    expect(adminLine({ mode: 'sample', weeklySpace: 'PROD', lastWeekly: { week: '2026-W51', state: 'written', title: 't', space: 'PROD' } }).weekly).toBe('Space PROD, last page 2026-W51');
    expect(adminLine({ mode: 'sample', weeklySpace: 'PROD', lastWeekly: { week: '2026-W51', state: 'failed', title: null, space: 'PROD' } }).weekly).toBe('Space PROD, 2026-W51 did not write');
    expect(adminLine({ mode: 'x', weeklySpace: '', lastWeekly: null }).counting).toBe('Not chosen');
  });
});
