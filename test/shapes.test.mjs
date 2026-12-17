import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { tinySnapshot, tinyVectors, fakeEmbedder } = require('./helpers/fixtures.js');
const { harness } = require('./helpers/harness.js');
const S = require('./helpers/shapes.js');
const { adfText, requestText } = require('../src/engine/text.js');
const { chooseDefaults, normalize, smallProject } = require('../src/engine/config.js');
const { toIssue, countIdeas } = require('../src/engine/counting.js');

// Projects that look nothing like the sample: their own keys, types, workflows, resolutions and words.
const SCRUM = ['Epic', 'Story', 'Bug', 'Task', 'Subtask'];
const make = (project, issueTypes, extra = {}) => {
  const snapshot = tinySnapshot();
  return harness({ snapshot, vectors: tinyVectors(snapshot), embedder: fakeEmbedder, project, jiraOptions: { issueTypes }, minIdeas: 10, minLinks: 20, ...extra });
};
const own = async (t, config) => {
  const r = await t.call('useMyBacklog', config ? { config } : {});
  expect(r.ok).toBe(true);
  await t.queue.idle();
  return r;
};
const jobOf = async (t, name) => {
  const r = await t.call(name);
  expect(r.ok).toBe(true);
  await t.queue.idle();
  return (await t.call('jobStatus', { id: r.job.id })).job;
};
const rows = async (t) => (await t.call('counts')).ideas;
const person = (n) => `acct-${String(n).padStart(4, '0')}`;

/** A scrum project: `ideas` epics, and requests (stories and bugs) linked to them. */
function scrumProject(t, project, { epics = 12, perEpic = 3, link = 'Duplicate', resolutionFor = () => null } = {}) {
  const ideas = [];
  let p = 0;
  for (let e = 0; e < epics; e++) ideas.push(S.add(t.fake, project, { type: 'Epic', summary: `Idea ${e}: ${['printing', 'offline', 'reports', 'billing', 'search', 'export'][e % 6]} support ${e}`, reporter: person(p++), status: S.DOING }));
  const requests = [];
  ideas.forEach((idea, e) => {
    for (let r = 0; r < perEpic; r++) {
      const done = (e + r) % 2 === 0;
      const res = done ? resolutionFor(e, r) : null;
      const key = S.add(t.fake, project, { type: r % 2 ? 'Bug' : 'Story', summary: `Customer asks about ${['printing', 'offline', 'reports', 'billing', 'search', 'export'][e % 6]} ${e}-${r}`, reporter: person(p++), commenters: [person(p++)], votes: { self: 'x', votes: 2, hasVoted: false }, status: done ? S.DONE : S.OPEN, resolution: res, created: `2026-02-${String(1 + e).padStart(2, '0')}T0${r}:00:00.000+0000` });
      t.fake.link(link, key, idea);
      requests.push(key);
    }
  });
  return { ideas, requests };
}

describe('the defaults come from the project, not from the sample', () => {
  it('a scrum project with Epic, Story, Bug and Task: epics are ideas, the rest are requests, sub-tasks are neither', () => {
    const d = chooseDefaults(SCRUM.map((name) => ({ name, subtask: name === 'Subtask' })));
    expect(d.ideaTypes).toEqual(['Epic']);
    expect(d.requestTypes).toEqual(['Story', 'Bug', 'Task']);
    expect(d.linkTypes).toEqual(['Duplicate', 'is evidence for', 'Relates']);
  });
  it('a project with Idea or Suggestion keeps them first', () => {
    expect(chooseDefaults([{ name: 'Epic' }, { name: 'Suggestion' }, { name: 'Task' }]).ideaTypes).toEqual(['Suggestion']);
    expect(chooseDefaults([{ name: 'Idea' }, { name: 'Epic' }]).ideaTypes).toEqual(['Idea']);
  });
  it('a project with only Story, Bug and Task has no idea type by default: ideas are marked with a label, or the person picks a type', () => {
    const d = chooseDefaults([{ name: 'Story' }, { name: 'Bug' }, { name: 'Task' }]);
    expect(d.ideaTypes).toEqual([]);
    expect(d.requestTypes).toEqual(['Story', 'Bug', 'Task']);
  });
  it('projectShape reports each type with its issue count and the defaults, for the screen to show', async () => {
    const t = make('ZEN', SCRUM);
    scrumProject(t, 'ZEN', { epics: 4, perEpic: 2 });
    const r = await t.call('projectShape');
    expect(r.types.find((x) => x.name === 'Epic').issues).toBe(4);
    expect(r.types.find((x) => x.name === 'Story').issues).toBe(4);
    expect(r.types.find((x) => x.name === 'Subtask')).toMatchObject({ subtask: true, issues: 0 });
    expect(r.defaults.ideaTypes).toEqual(['Epic']);
    expect(r.linkTypes).toEqual(['Duplicate', 'Relates']);
    expect(r.minIdeas).toBe(10);
  });
});

describe('Epics as ideas in a scrum project (keys nothing like the sample)', () => {
  it('indexes the epics, counts the people behind linked stories and bugs, and ranks them', async () => {
    const t = make('ZEN', SCRUM);
    const { ideas } = scrumProject(t, 'ZEN');
    await own(t);
    const job = await jobOf(t, 'startRecover');
    expect(job.state).toBe('done');
    const r = await rows(t);
    expect(r).toHaveLength(12);
    // each epic: its own reporter + 3 requests x (reporter + 1 commenter) = 7 people
    expect(r.find((x) => x.key === ideas[0])).toMatchObject({ people: 7, own: 1, closed: 2, linked: 1 });
    expect(r.every((x) => x.key.startsWith('ZEN-'))).toBe(true);
  });
  it('the types the person picks decide what counts: a Task labelled as the idea type, Stories and Bugs as requests', async () => {
    const t = make('ACME2', ['Story', 'Bug', 'Task', 'Subtask']);
    const idea = S.add(t.fake, 'ACME2', { type: 'Task', summary: 'Single sign-on for the customer portal', reporter: person(1), labels: [] });
    for (let n = 0; n < 11; n++) S.add(t.fake, 'ACME2', { type: 'Task', summary: `Portal wish number ${n} sso`, reporter: person(100 + n) });
    const story = S.add(t.fake, 'ACME2', { type: 'Story', summary: 'Log in with the company account', reporter: person(2) });
    t.fake.link('Duplicate', story, idea);
    const first = await t.call('projectShape');
    expect(first.defaults.ideaTypes).toEqual([]);
    const shown = await own(t, { ideaTypes: ['Task'], requestTypes: ['Story', 'Bug'] });
    expect(shown.config).toMatchObject({ ideaTypes: ['Task'], requestTypes: ['Story', 'Bug'] });
    await jobOf(t, 'startRecover');
    const r = await rows(t);
    expect(r).toHaveLength(12);
    expect(r.find((x) => x.key === idea)).toMatchObject({ people: 2, linked: 1 });
  });
  it('relates-to links count too, and read the same from both ends', async () => {
    const t = make('ZEN', SCRUM);
    const { ideas, requests } = scrumProject(t, 'ZEN', { link: 'Relates' });
    await own(t);
    await jobOf(t, 'startRecover');
    const r = await rows(t);
    expect(r.find((x) => x.key === ideas[0]).people).toBe(7);
    expect(requests).toHaveLength(36);
  });
  it('a relates-to link between two requests does not pull one request into the other\'s idea', () => {
    const issues = new Map([
      ['Z-1', toIssue({ key: 'Z-1', fields: { summary: 'idea', issuetype: { name: 'Epic' }, status: S.OPEN, reporter: S.user('a') } }, { config: normalize({ ideaTypes: ['Epic'] }) })],
      ['Z-2', toIssue({ key: 'Z-2', fields: { summary: 'req 1', issuetype: { name: 'Story' }, status: S.OPEN, reporter: S.user('b'), issuelinks: [{ id: '1', type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, inwardIssue: { key: 'Z-1' } }] } }, { config: normalize({ ideaTypes: ['Epic'] }) })],
      ['Z-3', toIssue({ key: 'Z-3', fields: { summary: 'req 2', issuetype: { name: 'Story' }, status: S.OPEN, reporter: S.user('c'), issuelinks: [{ id: '2', type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, inwardIssue: { key: 'Z-2' } }] } }, { config: normalize({ ideaTypes: ['Epic'] }) })],
    ]);
    const { byIdea } = countIdeas(issues);
    expect([...byIdea.get('Z-1').people].sort()).toEqual(['a', 'b']);
  });
});

describe('closed requests with any resolution', () => {
  it('counts the people in requests closed as Done, Won\'t Do, and custom resolutions, not only Duplicate', async () => {
    const t = make('ZEN', SCRUM);
    const names = ['Done', "Won't Do", 'Cannot Reproduce', 'Gone Away', 'Duplicate', "Won't Fix"];
    const { ideas } = scrumProject(t, 'ZEN', { resolutionFor: (e, r) => names[(e + r) % names.length] });
    // Closed requests that carry a resolution other than Duplicate also have a different closing status.
    for (const issue of t.fake.issues.values()) if (issue.fields.status.statusCategory.key === 'done' && /Won/.test(issue.fields.resolution && issue.fields.resolution.name)) issue.fields.status = S.WONT;
    await own(t);
    await jobOf(t, 'startRecover');
    const r = await rows(t);
    // every request is counted whatever it was closed as: 7 people on each epic
    expect(r.every((x) => x.people === 7)).toBe(true);
    expect(r.find((x) => x.key === ideas[0])).toMatchObject({ closed: 2, linked: 1 });
    const evidence = await t.call('evidence', { issue: ideas[0] });
    expect(evidence.requests.filter((q) => q.closed)).toHaveLength(2);
  });
  it('a closed request with the Duplicate resolution and no link is a dead end, not a count', async () => {
    const t = make('ZEN', SCRUM);
    scrumProject(t, 'ZEN', { epics: 11, perEpic: 1 });
    S.add(t.fake, 'ZEN', { type: 'Story', summary: 'Lonely request', reporter: person(900), status: S.DONE, resolution: 'Duplicate' });
    await own(t);
    const job = await jobOf(t, 'startRecover');
    expect(job.result.deadEnds).toBe(1);
  });
});

describe('small and empty projects say something useful on every screen', () => {
  it('a project with 0 links: ideas are counted, the Map says how few, the self-test says it needs links', async () => {
    const t = make('ZEN', SCRUM);
    for (let e = 0; e < 12; e++) S.add(t.fake, 'ZEN', { type: 'Epic', summary: `Wish ${e} about ${['pdf', 'maps', 'tags', 'audit'][e % 4]}`, reporter: person(e) });
    for (let r = 0; r < 6; r++) S.add(t.fake, 'ZEN', { type: 'Story', summary: `Please add pdf ${r}`, reporter: person(50 + r) });
    await own(t);
    await jobOf(t, 'startRecover');
    const c = await t.call('counts');
    expect(c.ideas).toHaveLength(12);
    expect(c.ideas.every((x) => x.people === 1)).toBe(true);
    expect(c.notes.ranking).toBeNull();
    expect(c.notes.selftest).toBe('No links yet. Self-test needs at least 20.');
    const st = await jobOf(t, 'startSelfTest');
    expect(st.state).toBe('done');
    expect(st.result).toMatchObject({ tooFew: true, n: 0, needed: 20, message: 'No links yet. Self-test needs at least 20.' });
    const q = await jobOf(t, 'startQueue');
    expect(q.result.matched).toBe(6);
    expect((await t.call('queueList')).cards).toHaveLength(6);
  });
  it('a project with 5 issues: 3 ideas, 2 requests, one link', async () => {
    const t = make('TINY', SCRUM);
    const ideas = [0, 1, 2].map((n) => S.add(t.fake, 'TINY', { type: 'Epic', summary: `Idea ${n} dark theme`, reporter: person(n) }));
    const a = S.add(t.fake, 'TINY', { type: 'Story', summary: 'dark theme please', reporter: person(10) });
    S.add(t.fake, 'TINY', { type: 'Bug', summary: 'cannot find the dark switch', reporter: person(11) });
    t.fake.link('Duplicate', a, ideas[0]);
    const indexed = await own(t);
    expect(indexed.ok).toBe(true);
    const idx = await t.call('jobStatus', { id: indexed.job.id });
    expect(idx.job.result).toMatchObject({ indexed: 3, tooFew: true });
    await jobOf(t, 'startRecover');
    const c = await t.call('counts');
    expect(c.notes.ranking).toBe('Only 3 ideas. Headcount needs at least 10 to rank.');
    expect(c.notes.selftest).toBe('Only 1 link. Self-test needs at least 20.');
    expect(c.ideas.find((x) => x.key === ideas[0]).people).toBe(2);
    const q = await jobOf(t, 'startQueue');
    expect(q.state).toBe('done');
    expect((await t.call('queueList')).note).toBe('Only 3 ideas. Headcount needs at least 10 to rank.');
  });
  it('a project with no ideas at all gets H004 with a way forward', async () => {
    const t = make('EMPTY', SCRUM);
    S.add(t.fake, 'EMPTY', { type: 'Story', summary: 'a story', reporter: person(1) });
    const r = await t.call('useMyBacklog');
    await t.queue.idle();
    const job = (await t.call('jobStatus', { id: r.job.id })).job;
    expect(job.state).toBe('failed');
    expect(job.error).toMatchObject({ code: 'H004' });
    expect(job.error.message).toMatch(/change which issue types count as ideas/);
  });
  it('the sentences are one function every screen shares', () => {
    expect(smallProject({ ideas: 0 }).ranking).toBe('No ideas yet. Headcount needs at least 10 to rank.');
    expect(smallProject({ ideas: 1 }).ranking).toBe('Only 1 idea. Headcount needs at least 10 to rank.');
    expect(smallProject({ ideas: 10 }).ranking).toBeNull();
    expect(smallProject({ links: 19 }).selftest).toBe('Only 19 links. Self-test needs at least 20.');
    expect(smallProject({ links: 20 }).selftest).toBeNull();
  });
});

describe('the self-test and the queue on a real project', () => {
  it('replays 30 filed requests against their epics once there are enough links', async () => {
    const t = make('ZEN', SCRUM);
    scrumProject(t, 'ZEN', { epics: 12, perEpic: 3 });
    await own(t);
    await jobOf(t, 'startRecover');
    const st = await jobOf(t, 'startSelfTest');
    expect(st.result.tooFew).toBeUndefined();
    expect(st.result.n).toBe(36);
    expect(st.result.replay.firstPick).toBeGreaterThanOrEqual(0);
    expect(st.result.keyword.firstPick).toBeGreaterThanOrEqual(0);
  });
  it('the queue offers open stories and bugs with no link, and never an epic', async () => {
    const t = make('ZEN', SCRUM);
    scrumProject(t, 'ZEN', { epics: 11, perEpic: 1 });
    const open = S.add(t.fake, 'ZEN', { type: 'Story', summary: 'Customer asks about printing 0-9', reporter: person(700) });
    await own(t);
    const q = await jobOf(t, 'startQueue');
    expect(q.state).toBe('done');
    const cards = (await t.call('queueList')).cards;
    expect(cards.map((c) => c.request)).toEqual([open]);
    expect(cards[0].proposals).toHaveLength(3);
  });
  it('Approve on a real project writes the link and counts the person, and undo puts it back', async () => {
    const t = make('ZEN', SCRUM);
    const { ideas } = scrumProject(t, 'ZEN', { epics: 11, perEpic: 1 });
    const open = S.add(t.fake, 'ZEN', { type: 'Bug', summary: 'Customer asks about printing again', reporter: person(701) });
    await own(t);
    await jobOf(t, 'startRecover');
    await jobOf(t, 'startQueue');
    const before = (await rows(t)).find((x) => x.key === ideas[0]).people;
    const a = await t.call('approve', { request: open, idea: ideas[0] });
    expect(a).toMatchObject({ ok: true, peopleBefore: before, people: before + 1 });
    const u = await t.call('undo', { undoId: a.undoId });
    expect(u.ok).toBe(true);
    expect((await rows(t)).find((x) => x.key === ideas[0]).people).toBe(before);
  });
  it('changing which types are ideas reads the ideas again', async () => {
    const t = make('ZEN', SCRUM);
    scrumProject(t, 'ZEN', { epics: 11, perEpic: 1 });
    await own(t);
    const r = await t.call('saveConfig', { config: { ideaTypes: ['Epic', 'Task'] } });
    expect(r.config.ideaTypes).toEqual(['Epic', 'Task']);
    expect(r.config.requestTypes).toEqual(['Story', 'Bug', 'Task']);
    await t.queue.idle();
  });
});

describe('5,000 issues: paging and 429', () => {
  it('Recover reads every page, waits out a 429 and a 503, and counts every request', async () => {
    const t = make('BIG', SCRUM);
    const ideas = [];
    for (let e = 0; e < 40; e++) ideas.push(S.add(t.fake, 'BIG', { type: 'Epic', summary: `Idea ${e} about ${['pdf', 'maps', 'tags', 'audit'][e % 4]}`, reporter: person(e) }));
    for (let r = 0; r < 4960; r++) {
      const key = S.add(t.fake, 'BIG', { type: r % 3 ? 'Story' : 'Bug', summary: `Request ${r} about ${['pdf', 'maps', 'tags', 'audit'][r % 4]}`, reporter: person(1000 + r), status: r % 2 ? S.DONE : S.OPEN, resolution: r % 2 ? 'Done' : null });
      if (r % 5 !== 0) t.fake.link('Duplicate', key, ideas[r % 40]);
    }
    expect(t.fake.issues.size).toBe(5000);
    await own(t);
    t.fake.clearCalls();
    t.fake.failNext((m, p) => p === '/rest/api/3/search/jql', 429, false, { 'Retry-After': '2' });
    t.fake.failNext((m, p) => p === '/rest/api/3/search/jql', 503);
    const job = await jobOf(t, 'startRecover');
    expect(job.state).toBe('done');
    const pages = t.fake.calls.filter((c) => c.path === '/rest/api/3/search/jql').length;
    expect(pages).toBeGreaterThanOrEqual(50 + 2); // 5,000 issues at 100 a page, plus the two refused tries
    expect(t.waits.length).toBe(2);
    expect(t.waits[0]).toBeGreaterThanOrEqual(2000);
    const r = await rows(t);
    expect(r).toHaveLength(40);
    // 4,960 requests, one in five unlinked: 3,968 linked, 99.2 per idea, plus the idea's own reporter
    const totalRequests = r.reduce((a, x) => a + x.closed + x.linked, 0);
    expect(totalRequests).toBe(3968);
    expect(r.reduce((a, x) => a + x.people, 0)).toBe(3968 + 40);
  }, 120000);
});

describe('words and descriptions of any kind', () => {
  it('non-English titles and descriptions are kept whole and go through the whole path', async () => {
    const t = make('DE1', SCRUM);
    const titles = ['Exportieren als PDF-Datei für Prüfer', 'Modo oscuro para la aplicación móvil', 'ダークモードを追加してください', 'Автоматическое резервное копирование', 'Drucken von Berichten mit Überschrift', 'Búsqueda por etiquetas en el tablero', 'Mehrsprachige Benutzeroberfläche', 'Notificaciones por correo electrónico', 'Zugriff ohne Netzwerkverbindung', 'Rechnungen als Sammelüberweisung', 'Dashboard mit Kennzahlen für Teamleiter'];
    const ideas = titles.map((title, n) => S.add(t.fake, 'DE1', { type: 'Epic', summary: title, description: S.adf(`Beschreibung ${n}: größere Änderungen für die Kunden in Köln`), reporter: person(n) }));
    const req = S.add(t.fake, 'DE1', { type: 'Story', summary: 'Berichte drucken mit Überschrift bitte', description: S.adf('Wir brauchen die Überschrift auf jeder Seite.', 'Danke für eure Hilfe!'), reporter: person(80) });
    await own(t);
    await jobOf(t, 'startRecover');
    expect((await rows(t))).toHaveLength(11);
    const q = await jobOf(t, 'startQueue');
    expect(q.state).toBe('done');
    const card = (await t.call('queueList')).cards[0];
    expect(card.request).toBe(req);
    expect(card.text).toBe('Wir brauchen die Überschrift auf jeder Seite. Danke für eure Hilfe!');
    expect(card.proposals[0].key).toBe(ideas[4]);
    expect(card.draft).toBe('Berichte drucken mit Überschrift bitte');
  });
  it('empty descriptions (missing, null, empty text, an empty document) do not stop anything', () => {
    for (const d of [undefined, null, '', { version: 1, type: 'doc', content: [] }, { version: 1, type: 'doc', content: [{ type: 'paragraph' }] }, { version: 1, type: 'doc', content: [{ type: 'paragraph', content: [] }] }]) {
      expect(requestText('A title', d)).toEqual({ title: 'A title', text: '' });
    }
  });
  it('ADF: paragraphs, lists, tables, line breaks, mentions and cards read as plain words that do not run together', () => {
    const doc = { version: 1, type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Hello' }, { type: 'hardBreak' }, { type: 'text', text: 'world', marks: [{ type: 'strong' }] }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'first' }] }] }, { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'second' }] }] }] },
      { type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'abc', text: '@Sam' } }, { type: 'text', text: ' asked' }] },
      { type: 'codeBlock', content: [{ type: 'text', text: 'npm run build' }] },
      { type: 'paragraph', content: [{ type: 'inlineCard', attrs: { url: 'https://example.com/a' } }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cell one' }] }] }, { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cell two' }] }] }] }] },
    ] };
    const text = adfText(doc).replace(/\s+/g, ' ').trim();
    expect(text).toBe('Hello world first second @Sam asked npm run build https://example.com/a cell one cell two');
    expect(adfText('plain string body')).toBe('plain string body');
    expect(adfText({ type: 'doc', content: 'not a list' })).toBe('');
  });
  it('no vote counts at all (the votes field is off or missing) counts people and shows 0 votes', async () => {
    const t = make('NOV', SCRUM);
    const idea = S.add(t.fake, 'NOV', { type: 'Epic', summary: 'Idea without votes', reporter: person(1), votes: null });
    for (let n = 0; n < 10; n++) S.add(t.fake, 'NOV', { type: 'Epic', summary: `Other idea ${n}`, reporter: person(20 + n), votes: null });
    const req = S.add(t.fake, 'NOV', { type: 'Story', summary: 'A request', reporter: person(2), votes: null });
    t.fake.link('Duplicate', req, idea);
    await own(t);
    await jobOf(t, 'startRecover');
    expect((await rows(t)).find((x) => x.key === idea)).toMatchObject({ people: 2, votes: 0, votesNotCounted: 0 });
  });
  it('a request whose reporter was deleted or is an automation account adds no person and does not crash', async () => {
    const t = make('ZEN', SCRUM);
    const { ideas } = scrumProject(t, 'ZEN', { epics: 10, perEpic: 1 });
    const stray = S.add(t.fake, 'ZEN', { type: 'Story', summary: 'Anonymous', reporter: null, commenters: [] });
    t.fake.link('Duplicate', stray, ideas[0]);
    await own(t);
    await jobOf(t, 'startRecover');
    expect((await rows(t)).find((x) => x.key === ideas[0]).people).toBe(1 + 2 + 0);
  });
});
