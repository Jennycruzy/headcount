import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const S = require('./helpers/shapes.js');

const SCRUM = ['Epic', 'Story', 'Bug', 'Task', 'Subtask'];
const OPEN_CTX = { principal: { accountId: 'user-1' } };

/** Two ideas that ask the same thing, plus filler ideas. Person "shared" asked on both. */
async function setup({ close = false } = {}) {
  const snapshot = tinySnapshot();
  const t = harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder, project: 'ZEN', jiraOptions: { issueTypes: SCRUM } });
  const f = t.fake;
  const keep = S.add(f, 'ZEN', { type: 'Epic', summary: 'Export a board as a pdf file', reporter: 'ann' });
  const other = S.add(f, 'ZEN', { type: 'Epic', summary: 'Export the board as a pdf file', reporter: 'bob', commenters: ['cy'] });
  for (let n = 0; n < 4; n++) S.add(f, 'ZEN', { type: 'Epic', summary: `Unrelated wish ${n} about tags`, reporter: `z${n}` });
  const r1 = S.add(f, 'ZEN', { type: 'Story', summary: 'Need pdf export', reporter: 'p1', votes: { votes: 3 } });
  const r2 = S.add(f, 'ZEN', { type: 'Story', summary: 'Save board as pdf', reporter: 'shared', status: S.DONE, resolution: 'Done' });
  const r3 = S.add(f, 'ZEN', { type: 'Bug', summary: 'pdf of the board', reporter: 'shared' });
  const r4 = S.add(f, 'ZEN', { type: 'Story', summary: 'print board pdf', reporter: 'p4', votes: { votes: 2 } });
  const both = S.add(f, 'ZEN', { type: 'Story', summary: 'pdf export again', reporter: 'p5' });
  f.link('Duplicate', r1, keep); f.link('Duplicate', r2, keep);
  f.link('Duplicate', r3, other); f.link('Relates', r4, other);
  f.link('Duplicate', both, keep); f.link('Duplicate', both, other);
  await t.call('useMyBacklog'); await t.queue.idle();
  await t.call('startRecover'); await t.queue.idle();
  const count = async (k) => (await t.call('counts')).ideas.find((i) => i.key === k);
  const linksOf = async (k) => (await t.jira.linksOf(k)).map((l) => `${l.type}:${l.direction}:${l.key}`).sort();
  return { t, f, keep, other, r: { r1, r2, r3, r4, both }, count, linksOf };
}

describe('the merge screen shows exactly what will move', () => {
  it('lists each request, who is already on the kept idea, and the counts before and after, without writing anything', async () => {
    const { t, keep, other, r } = await setup();
    t.fake.clearCalls();
    const p = await t.call('mergePreview', { keep, other });
    expect(p.ok).toBe(true);
    expect(t.fake.writes()).toHaveLength(0);
    expect(p.keep).toMatchObject({ key: keep, title: 'Export a board as a pdf file' });
    expect(p.moves.map((m) => m.request).sort()).toEqual([r.r3, r.r4, r.both].sort());
    expect(p.moves.find((m) => m.request === r.both).alsoOnKeep).toBe(true);
    expect(p.link).toEqual({ from: other, to: keep, type: 'Duplicate', says: `${other} duplicates ${keep}` });
    // kept: ann, p1, shared, p5. merged adds p4, bob, cy (shared and p5 are already there)
    expect(p.peopleBefore).toBe(4);
    expect(p.peopleAfter).toBe(7);
    expect(p.peopleGained).toBe(3);
    expect(p.closeNote).toContain(`${other} stays open`);
  });
  it('refuses the same idea twice, an unknown key, a request instead of an idea, and a closed idea to keep', async () => {
    const { t, keep, other, r } = await setup();
    expect(await t.call('mergePreview', { keep, other: keep })).toMatchObject({ ok: false, code: 'merge-same' });
    expect(await t.call('mergePreview', { keep, other: 'ZEN-999' })).toMatchObject({ ok: false, code: 'merge-unknown' });
    expect(await t.call('mergePreview', { keep, other: r.r1 })).toMatchObject({ ok: false, code: 'merge-not-idea' });
    expect(await t.call('mergePreview', { keep: '', other })).toMatchObject({ ok: false, code: 'merge-keys' });
    t.fake.setStatusDone(keep);
    expect(await t.call('mergePreview', { keep, other })).toMatchObject({ ok: false, code: 'merge-closed' });
  });
});

describe('merging', () => {
  it('moves every request link to the kept idea, counts each person once, and links the other idea to it without closing it', async () => {
    const { t, keep, other, r, count, linksOf } = await setup();
    const out = await t.call('mergeIdeas', { keep, other });
    expect(out).toMatchObject({ ok: true, keep, other, moved: 3, peopleBefore: 4, people: 7, closed: false });
    expect(out.failures).toEqual([]);
    // links
    expect(await linksOf(r.r3)).toEqual([`Duplicate:outward:${keep}`]);
    expect(await linksOf(r.r4)).toEqual([`Relates:outward:${keep}`]);
    expect(await linksOf(r.both)).toEqual([`Duplicate:outward:${keep}`]); // already on the kept idea: one link, not two
    expect(await linksOf(other)).toEqual([`Duplicate:outward:${keep}`]);
    // counts
    const k = await count(keep);
    expect(k.people).toBe(7);
    expect(k.closed + k.linked).toBe(5 + 1 - 0); // r1, r2, r3, r4, both, and the other idea read as one more linked request
    expect(await count(other)).toBeUndefined();
    // not closed by default
    expect(t.fake.issues.get(other).fields.status.statusCategory.key).not.toBe('done');
  });
  it('a person who asked on both ideas is counted once', async () => {
    const { t, keep, other, count } = await setup();
    await t.call('mergeIdeas', { keep, other });
    const e = await t.call('evidence', { issue: keep });
    const ids = e.rows.map((x) => x.id);
    expect(ids.filter((i) => i === 'shared')).toHaveLength(1);
    expect(new Set(ids).size).toBe(ids.length);
    expect((await count(keep)).people).toBe(ids.length);
  });
  it('closes the other idea only when asked', async () => {
    const { t, keep, other, count } = await setup();
    const out = await t.call('mergeIdeas', { keep, other, close: true });
    expect(out.closed).toBe(true);
    expect(t.fake.issues.get(other).fields.status.statusCategory.key).toBe('done');
    expect((await count(keep)).people).toBe(7);
  });
  it('a Recover afterwards gives the same count the merge stored, closed or not', async () => {
    for (const close of [false, true]) {
      const { t, keep, other, count } = await setup();
      await t.call('mergeIdeas', { keep, other, close });
      const stored = await t.engine.resolvers.counts({}, t.ctx);
      const before = stored.ideas.map((i) => [i.key, i.people, i.closed, i.linked]).sort();
      await t.call('startRecover'); await t.queue.idle();
      const again = (await t.call('counts')).ideas.map((i) => [i.key, i.people, i.closed, i.linked]).sort();
      expect(again).toEqual(before);
      expect(await count(other)).toBeUndefined();
    }
  });
  it('hides the merged idea from matches and from the repeat list', async () => {
    const { t, keep, other } = await setup();
    const before = await t.call('repeatIdeas');
    expect(before.pairs.some((x) => [x.a.key, x.b.key].sort().join() === [keep, other].sort().join())).toBe(true);
    await t.call('mergeIdeas', { keep, other });
    const after = await t.call('repeatIdeas');
    expect(after.pairs.some((x) => x.a.key === other || x.b.key === other)).toBe(false);
    const w = await t.engine.actions.whichIdea({ requestText: 'export a board as pdf for printing' }, OPEN_CTX);
    expect(w.matches.map((m) => m.key)).not.toContain(other);
  });
  it('an undo of the merge puts the links, the counts and the open state back', async () => {
    const { t, keep, other, r, count, linksOf } = await setup();
    const was = { keep: await count(keep), other: await count(other), r3: await linksOf(r.r3), r4: await linksOf(r.r4), both: await linksOf(r.both), otherLinks: await linksOf(other), keepLinks: await linksOf(keep) };
    const out = await t.call('mergeIdeas', { keep, other, close: true });
    const u = await t.call('mergeUndo', { undoId: out.undoId });
    expect(u).toMatchObject({ ok: true, keep, other, restored: 3, failures: [] });
    expect(await linksOf(r.r3)).toEqual(was.r3);
    expect(await linksOf(r.r4)).toEqual(was.r4);
    expect(await linksOf(r.both)).toEqual(was.both);
    expect(await linksOf(other)).toEqual(was.otherLinks);
    expect(await linksOf(keep)).toEqual(was.keepLinks);
    expect(await count(keep)).toEqual(was.keep);
    expect(await count(other)).toEqual(was.other);
    expect(t.fake.issues.get(other).fields.status.statusCategory.key).not.toBe('done');
    // the other idea is listed again, and a second undo says there is nothing to undo
    expect((await t.call('repeatIdeas')).pairs.length).toBeGreaterThan(0);
    expect(await t.call('mergeUndo', { undoId: out.undoId })).toMatchObject({ ok: false, code: 'nothing-to-undo' });
  });
  it('the property on the kept idea shows the new count', async () => {
    const { t, keep, other } = await setup();
    await t.call('mergeIdeas', { keep, other });
    expect(t.fake.issues.get(keep).props.headcount.people).toBe(7);
  });
});

describe('the Rovo action merge-ideas', () => {
  it('refuses without confirm yes and changes nothing', async () => {
    const { t, keep, other } = await setup();
    t.fake.clearCalls();
    for (const confirm of [undefined, '', 'no', 'maybe']) {
      const r = await t.engine.actions.mergeIdeas({ keepKey: keep, mergeKey: other, confirm }, OPEN_CTX);
      expect(r).toMatchObject({ ok: false, code: 'needs-confirm' });
    }
    expect(t.fake.writes()).toHaveLength(0);
  });
  it('with confirm yes it runs the same engine function as the button, link only by default', async () => {
    const a = await setup();
    const viaAction = await a.t.engine.actions.mergeIdeas({ keepKey: a.keep, mergeKey: a.other, confirm: 'yes' }, OPEN_CTX);
    const b = await setup();
    const viaButton = await b.t.call('mergeIdeas', { keep: b.keep, other: b.other });
    const strip = ({ undoId, ...rest }) => rest;
    expect(strip(viaAction)).toEqual(strip(viaButton));
    expect(a.t.fake.issues.get(a.other).fields.status.statusCategory.key).not.toBe('done');
    const c = await setup();
    const closing = await c.t.engine.actions.mergeIdeas({ keepKey: c.keep, mergeKey: c.other, close: 'yes', confirm: 'YES' }, OPEN_CTX);
    expect(closing.closed).toBe(true);
  });
  it('works with every input missing, asking for the keys', async () => {
    const { t } = await setup();
    expect(await t.engine.actions.mergeIdeas({ confirm: 'yes' }, OPEN_CTX)).toMatchObject({ ok: false, code: 'merge-keys' });
  });
});
