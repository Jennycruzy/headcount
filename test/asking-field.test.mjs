import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const { createFakeJira } = require('./helpers/fake-jira.js');
const { createJira } = require('../src/engine/jira.js');
const { askingFieldType } = require('../src/engine/field.js');

const TYPE = askingFieldType({ appAri: { appId: 'app' }, environmentAri: { environmentId: 'dev' } });
const FIELDS = [
  { id: 'customfield_1', name: 'People asking', schema: { custom: TYPE.replace('/dev/', '/prod/') } },
  { id: 'customfield_2', name: 'People asking', schema: { custom: TYPE } },
];
const make = async (fields = FIELDS) => {
  const snapshot = tinySnapshot();
  const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder, jiraOptions: { fields }, retry: { asking: { id: null, custom: () => TYPE } } });
  await t.call('startSample');
  await t.queue.idle();
  return t;
};
const recover = async (t) => {
  await t.call('startRecover');
  await t.queue.idle();
  return (await t.store.list('job', 'recover-')).map((r) => r.value).at(-1);
};
const writes = (t) => t.fake.calls.filter((c) => /\/app\/field\//.test(c.path));
const matches = async (t) => {
  const { ideas } = await t.call('counts');
  expect(ideas.length).toBeGreaterThan(0);
  for (const { value } of await t.store.list('idea_count')) expect(t.fake.issues.get(value.idea).fields.customfield_2).toBe(value.people.length);
};
afterEach(() => vi.restoreAllMocks());

describe('writing the People asking field', () => {
  it('names the field type the way Jira does, from the app and the environment', () => {
    expect(TYPE).toBe('ari:cloud:ecosystem::extension/app/dev/static/people-asking');
    expect(fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')).toContain('askingFieldType(api.getAppContext())');
  });

  it('Recover fills the field of every idea, in this environment only, without a history entry', async () => {
    const t = await make();
    expect((await recover(t)).state).toBe('done');
    await matches(t);
    for (const i of t.fake.issues.values()) expect(i.fields).not.toHaveProperty('customfield_1');
    expect(writes(t).length).toBe(1);
    expect(writes(t)[0].path).toContain('generateChangelog=false');
  });

  it('a second Recover with the same counts writes nothing', async () => {
    const t = await make();
    await recover(t);
    t.fake.calls.length = 0;
    await recover(t);
    expect(writes(t)).toEqual([]);
  });

  it('an approval and its undo keep the field equal to the count', async () => {
    const t = await make();
    await recover(t);
    await t.call('startQueue');
    await t.queue.idle();
    const card = (await t.call('queueList')).cards.find((c) => c.proposals.length);
    const r = await t.call('approve', { request: card.request, idea: card.proposals[0].key });
    expect(r.ok).toBe(true);
    await matches(t);
    expect(t.fake.issues.get(card.proposals[0].key).fields.customfield_2).toBe(r.people);
    await t.call('undo', { undoId: r.undoId });
    await matches(t);
  });

  it('a refused write never fails Recover or loses a count', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = await make();
    t.fake.failNext((m, p) => /\/app\/field\//.test(p), 403, true);
    const job = await recover(t);
    expect(job.state).toBe('done');
    expect(job.result.propertyFailures || []).toEqual([]);
    expect(warn).toHaveBeenCalled();
  });

  it('a site without the field is counted as before', async () => {
    const t = await make([]);
    expect((await recover(t)).state).toBe('done');
    expect(writes(t)).toEqual([]);
  });

  it('sends large backlogs in parts of 100', async () => {
    const fake = createFakeJira({ projects: ['HC'], fields: FIELDS });
    const values = Array.from({ length: 250 }, (_, n) => ({ id: fake.addIssue('HC', { summary: 's', issuetype: 'Task' }).key.replace('HC-', ''), people: n }));
    const jira = createJira(fake.request, fake.route, { asking: { id: null, custom: () => TYPE } });
    await jira.setAsking(await jira.askingField(), values);
    expect(writes({ fake }).map((c) => c.body.updates.length)).toEqual([100, 100, 50]);
    expect(fake.issues.get('HC-250').fields.customfield_2).toBe(249);
  });
});
