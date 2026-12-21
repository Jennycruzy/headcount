import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const { accepted, createStore, createMemoryStore } = require('../src/engine/store.js');
const { storedAccounts } = require('../src/engine/privacy.js');

async function ready() {
  const snapshot = tinySnapshot();
  const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder });
  await t.call('startSample'); await t.queue.idle();
  await t.call('startRecover'); await t.queue.idle();
  t.idea = (await t.store.list('idea_count'))[0].value;
  t.say = () => t.engine.actions.approveMatch({ project: t.project, ideaKey: t.idea.idea, requestText: 'let us pick the colour of each slice', confirm: 'yes' }, { principal: { accountId: 'person-9' } });
  t.typed = () => [...t.fake.issues.values()].filter((i) => JSON.stringify(i).includes('let us pick the colour of each slice'));
  return t;
}

describe('storage keys', () => {
  it('knows what Forge accepts, and the in-memory store refuses the rest as Forge does', async () => {
    for (const ok of ['undo:HD-1:HD-2:2026-12-21T22:39:31.007Z', 'settings:last_recover:HD:HR', 'a b#c_d']) expect(accepted(ok), ok).toBe(true);
    for (const bad of ['undo:HD-1>HD-2', 'a@b', 'a,b', 'é', ' ', '', 'x'.repeat(501)]) expect(accepted(bad), bad).toBe(false);
    await expect(createMemoryStore().set('undo', 'HD-1>HD-2', {})).rejects.toThrow('refuses');
    expect(await createMemoryStore().get('match', 'ÄÖ"')).toBeUndefined();
  });
  it('never sends Forge a read for a key it would refuse', async () => {
    const asked = []; const s = createStore({ get: async (k) => { asked.push(k); return 1; } }, {});
    expect(await s.get('match', 'x>y')).toBeUndefined();
    expect(await s.get('match', 'HD-1')).toBe(1);
    expect(asked).toEqual(['match:HD-1']);
  });
});

describe('a request typed in chat', () => {
  it('is counted, and can be undone', async () => {
    const t = await ready(); const out = await t.say();
    expect(out).toMatchObject({ ok: true, created: true, people: t.idea.people.length + 1 });
    expect(await t.call('undo', { undoId: out.undoId })).toMatchObject({ ok: true, people: t.idea.people.length });
  });
  it('is finished, not created a second time, when a write failed and the agent asks again', async () => {
    const t = await ready(); const set = t.store.set; let broken = true;
    t.store.set = async (entity, id, value) => { if (entity === 'undo' && broken) throw new Error('storage is away'); return set(entity, id, value); };
    await expect(t.say()).rejects.toThrow('storage is away');
    expect((await t.store.get('idea_count', t.idea.idea)).people).toEqual(t.idea.people);
    broken = false;
    expect(await t.say()).toMatchObject({ ok: true, people: t.idea.people.length + 1 });
    expect(t.typed()).toHaveLength(1);
  });
  it('keeps who typed it where the personal data report finds it', async () => {
    const t = await ready(); await t.say();
    expect((await storedAccounts(t.store, () => '2026-12-21')).map((a) => a.accountId)).toContain('person-9');
  });
});
