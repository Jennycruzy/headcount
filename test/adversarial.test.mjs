import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { toIssue, countIdeas, walkToIdeas, toRecord, toProperty } = require('../src/engine/counting.js');
const { adfText, requestText, draftIdeaTitle } = require('../src/engine/text.js');
const { createJira } = require('../src/engine/jira.js');
const { createFakeJira } = require('./helpers/fake-jira.js');

const raw = (key, { labels = [], done = false, links = [], reporter, commenters = [], votes = 0, type = 'Task', summary = key, accountType = 'atlassian' } = {}) => ({
  key,
  fields: {
    summary, labels, issuetype: { name: type }, votes: { votes },
    status: { statusCategory: { key: done ? 'done' : 'new' } },
    reporter: reporter === undefined ? null : reporter === null ? null : { accountId: reporter, accountType },
    comment: { comments: commenters.map((c) => ({ author: typeof c === 'string' ? { accountId: c, accountType: 'atlassian' } : c })) },
    issuelinks: links.map((l, i) => ({ id: `${key}-${i}`, type: { name: l.type || 'Duplicate' }, [l.dir === 'in' ? 'inwardIssue' : 'outwardIssue']: { key: l.key } })),
  },
});
const model = (...list) => new Map(list.map((r) => [r.key, toIssue(r)]));
const idea = (key, o = {}) => raw(key, { labels: ['headcount-idea'], ...o });
const dup = (key, to, o = {}) => raw(key, { done: true, links: [{ dir: 'out', key: to }], ...o });
const peopleOf = (issues, key) => [...countIdeas(issues).byIdea.get(key).people].sort();

describe('text from any script', () => {
  const samples = {
    arabic: 'أريد تصدير اللوحات إلى ملف PDF',
    hebrew: 'ייצוא לוחות לקובץ PDF',
    mixed: 'Export לוח to PDF ملف',
    japanese: 'ボードをPDFに書き出す',
    emoji: 'Export boards \u{1F4CA}\u{1F680} to PDF',
    zwj: 'Team \u{1F468}\u200D\u{1F469}\u200D\u{1F467} planner',
    combining: 'Cafe\u0301 board',
    controls: 'Board\u0000 with\u0007 controls',
    rtlMark: '\u202Bexport\u202C boards',
  };
  for (const [name, text] of Object.entries(samples)) {
    it(`${name}: the summary, the description and the drafted title keep every character that is text`, () => {
      const issue = toIssue(raw('R-1', { summary: text }));
      expect(issue.summary).toBe(text);
      expect(requestText(text, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })).toEqual({ title: text, text: text.replace(/\s+/g, ' ').trim() });
      const title = draftIdeaTitle(text);
      expect(title.length).toBeGreaterThan(0);
      expect(title.length).toBeLessThanOrEqual(100);
      expect(title).not.toMatch(/\n/);
    });
  }
  it('a drafted title never cuts a surrogate pair in half', () => {
    const long = '\u{1F4CA}'.repeat(150);
    const t = draftIdeaTitle(long);
    expect(t.endsWith('...')).toBe(true);
    expect(() => encodeURIComponent(t)).not.toThrow();
    expect(Array.from(t)).toHaveLength(100);
  });
  it('a 10,000-character description is cut to 300 characters for matching, and the title is not touched', () => {
    const big = 'word '.repeat(2000);
    const r = requestText('Title', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: big }] }] });
    expect(r.title).toBe('Title');
    expect(r.text.length).toBe(300);
    expect(requestText('T', big).text.length).toBe(300);
  });
  it('a 10,000-character title is drafted into a 100-character idea title', () => {
    expect(draftIdeaTitle('x'.repeat(10000)).length).toBe(100);
  });
  it.each([
    ['empty', ''], ['spaces', '   '], ['tabs and newlines', '\t\n \r\n'], ['null', null], ['undefined', undefined], ['punctuation only', '...!?'],
  ])('an empty summary (%s) gives the neutral title and no crash', (_, v) => {
    expect(draftIdeaTitle(v)).toBe('New idea');
    const r = raw('R-1'); r.fields.summary = v;
    expect(toIssue(r).summary).toBe(typeof v === 'string' ? v : '');
  });
  it.each([
    [null, ''], [undefined, ''], ['', ''], [42, ''], [{}, ''], [{ type: 'doc' }, ''], [{ type: 'doc', content: 'bad' }, ''], [{ type: 'doc', content: [null] }, ''],
    [{ type: 'doc', content: [{ type: 'paragraph' }] }, ''], ['plain', 'plain'],
  ])('a description of %j reads as %j', (value, expected) => {
    expect(adfText(value)).toBe(expected);
  });
  it('a deeply nested document is read without a stack problem', () => {
    let node = { type: 'text', text: 'deep' };
    for (let i = 0; i < 400; i++) node = { type: 'blockquote', content: [node] };
    expect(adfText({ type: 'doc', content: [node] })).toBe('deep');
  });
  it('removes filler words in more than one case', () => {
    expect(draftIdeaTitle('PLEASE add dark mode.')).toBe('Add dark mode');
    expect(draftIdeaTitle('We need   export!!')).toBe('Export');
    expect(draftIdeaTitle('feature request: sso')).toBe('Sso');
  });
});

describe('chains that loop or run long', () => {
  it('A to B to A with no idea: both are dead ends, nobody is counted', () => {
    const issues = model(idea('I-1'), dup('A-1', 'A-2', { reporter: 'ann' }), dup('A-2', 'A-1', { reporter: 'bob' }));
    const out = countIdeas(issues);
    expect(out.deadEnds.sort()).toEqual(['A-1', 'A-2']);
    expect(out.byIdea.get('I-1').people.size).toBe(0);
  });
  it('A to B to A where B also reaches the idea: both count once', () => {
    const b = dup('A-2', 'A-1', { reporter: 'bob' });
    b.fields.issuelinks.push({ id: 'x', type: { name: 'Duplicate' }, outwardIssue: { key: 'I-1' } });
    const issues = model(idea('I-1'), dup('A-1', 'A-2', { reporter: 'ann' }), b);
    expect(peopleOf(issues, 'I-1')).toEqual(['ann', 'bob']);
    expect(countIdeas(issues).byIdea.get('I-1').closed).toBe(2);
  });
  it('a request that links to itself ends and counts nobody', () => {
    const issues = model(idea('I-1'), dup('A-1', 'A-1', { reporter: 'ann' }));
    expect(countIdeas(issues).deadEnds).toEqual(['A-1']);
  });
  it('two open ideas that duplicate each other are both kept and counted separately', () => {
    const issues = model(idea('I-1', { reporter: 'ann', links: [{ dir: 'out', key: 'I-2' }] }), idea('I-2', { reporter: 'bob', links: [{ dir: 'out', key: 'I-1' }] }));
    const { byIdea } = countIdeas(issues);
    expect([...byIdea.keys()].sort()).toEqual(['I-1', 'I-2']);
    expect(byIdea.get('I-1').people.size).toBe(1);
  });
  it.each([2, 10, 100, 1000, 5000])('a chain %i requests long reaches the idea and counts every person once', (n) => {
    const list = [idea('I-1')];
    for (let i = 1; i <= n; i++) list.push(dup(`R-${i}`, i === 1 ? 'I-1' : `R-${i - 1}`, { reporter: `u${i}` }));
    const issues = model(...list);
    const walk = walkToIdeas(`R-${n}`, issues);
    expect(walk.ideas).toEqual(['I-1']);
    expect(walk.depth).toBe(n - 1);
    expect(countIdeas(issues).byIdea.get('I-1').people.size).toBe(n);
  });
  it('a request linked to two ideas counts for both, and the person is on each once', () => {
    const issues = model(idea('I-1'), idea('I-2'), dup('R-1', 'I-1', { reporter: 'ann', links: [{ dir: 'out', key: 'I-1' }, { dir: 'out', key: 'I-2' }] }));
    const { byIdea } = countIdeas(issues);
    expect([...byIdea.get('I-1').people]).toEqual(['ann']);
    expect([...byIdea.get('I-2').people]).toEqual(['ann']);
  });
  it('the same link written twice counts the request once', () => {
    const issues = model(idea('I-1'), raw('R-1', { done: true, reporter: 'ann', links: [{ dir: 'out', key: 'I-1' }, { dir: 'out', key: 'I-1' }] }));
    const c = countIdeas(issues).byIdea.get('I-1');
    expect(c.requests).toEqual(['R-1']);
    expect(c.closed).toBe(1);
  });
  it('a link to an issue that was deleted or is in another project ends in a dead end, not an error', () => {
    const issues = model(idea('I-1'), dup('R-1', 'GONE-9', { reporter: 'ann' }));
    expect(countIdeas(issues).deadEnds).toEqual(['R-1']);
  });
});

describe('who counts as a person', () => {
  it('one account is one person, however many ways it asked', () => {
    const issues = model(idea('I-1', { reporter: 'ann', commenters: ['ann'] }), dup('R-1', 'I-1', { reporter: 'ann', commenters: ['ann', 'ann'] }));
    expect(peopleOf(issues, 'I-1')).toEqual(['ann']);
  });
  it('one human with two accounts is two people, because nothing in Jira says they are the same', () => {
    const issues = model(idea('I-1'), dup('R-1', 'I-1', { reporter: 'ann-work' }), dup('R-2', 'I-1', { reporter: 'ann-personal' }));
    expect(peopleOf(issues, 'I-1')).toEqual(['ann-personal', 'ann-work']);
  });
  it('an anonymous reporter (no account) adds nobody', () => {
    const issues = model(idea('I-1'), dup('R-1', 'I-1', { reporter: null }));
    expect(countIdeas(issues).byIdea.get('I-1').people.size).toBe(0);
    expect(countIdeas(issues).byIdea.get('I-1').closed).toBe(1);
  });
  it('a deleted commenter (an author with no account id) adds nobody, the others still count', () => {
    const issues = model(idea('I-1'), dup('R-1', 'I-1', { reporter: 'ann', commenters: [{ displayName: 'Former user' }, { accountId: null }, null, 'bob'] }));
    expect(peopleOf(issues, 'I-1')).toEqual(['ann', 'bob']);
  });
  it('an app account, as reporter or commenter, is not a person', () => {
    const issues = model(idea('I-1'), dup('R-1', 'I-1', { reporter: 'bot', accountType: 'app', commenters: [{ accountId: 'bot2', accountType: 'app' }, 'cy'] }));
    expect(peopleOf(issues, 'I-1')).toEqual(['cy']);
  });
  it('the note Headcount leaves after an approval does not add its author', () => {
    const r = raw('R-1', { reporter: 'ann' });
    r.fields.comment.comments.push({ author: { accountId: 'approver', accountType: 'atlassian' }, body: 'Headcount counted this request toward ID-1 (Title): 3 people ask for it now.' });
    expect(toIssue(r).people).toEqual(['ann']);
  });
  it('the reporter listed as a commenter too is on the request once', () => {
    expect(toIssue(raw('R-1', { reporter: 'ann', commenters: ['ann', 'bob'] })).people).toEqual(['ann', 'bob']);
  });
  it('counts of 0 people still make a record and a property', () => {
    const c = countIdeas(model(idea('I-1'))).byIdea.get('I-1');
    expect(toProperty(toRecord(c, 'T')).people).toBe(0);
  });
});

describe('ideas that are themselves closed or merged', () => {
  it('a closed idea is not ranked, and the people on its requests do not count anywhere', () => {
    const issues = model(idea('I-1', { done: true }), dup('R-1', 'I-1', { reporter: 'ann' }));
    const out = countIdeas(issues);
    expect(out.byIdea.has('I-1')).toBe(false);
    expect(out.deadEnds).toEqual(['R-1']);
  });
  it('a request chain that passes through a closed idea reaches the open idea behind it', () => {
    const closedIdea = idea('I-1', { done: true, links: [{ dir: 'out', key: 'I-2' }] });
    const issues = model(closedIdea, idea('I-2'), dup('R-1', 'I-1', { reporter: 'ann' }));
    expect(peopleOf(issues, 'I-2')).toEqual(['ann']);
  });
  it('an open idea that duplicates another open idea gives its people, and the people on its requests, to it, and is not ranked itself', () => {
    const issues = model(idea('I-1', { reporter: 'ann' }), idea('I-2', { reporter: 'bob', links: [{ dir: 'out', key: 'I-1' }] }), dup('R-1', 'I-2', { reporter: 'cy' }));
    const { byIdea } = countIdeas(issues);
    expect(byIdea.has('I-2')).toBe(false);
    expect([...byIdea.get('I-1').people].sort()).toEqual(['ann', 'bob', 'cy']);
  });
  it('a sub-task is never a request, and links of a type that does not count are ignored', () => {
    const sub = raw('S-1', { done: true, reporter: 'ann', links: [{ dir: 'out', key: 'I-1' }] });
    sub.fields.issuetype.subtask = true;
    const blocks = raw('B-1', { done: true, reporter: 'bob', links: [{ dir: 'out', key: 'I-1', type: 'Blocks' }] });
    const out = countIdeas(model(idea('I-1'), sub, blocks));
    expect(out.byIdea.get('I-1').people.size).toBe(0);
  });
});

describe('a large backlog', () => {
  it('counts 5,000 requests over 200 ideas, with chains and shared people, quickly and exactly', () => {
    const list = [];
    for (let i = 1; i <= 200; i++) list.push(idea(`I-${i}`));
    for (let r = 1; r <= 5000; r++) {
      const parent = r % 5 === 0 && r > 5 ? `R-${r - 5}` : `I-${(r % 200) + 1}`;
      list.push(dup(`R-${r}`, parent, { reporter: `u${r % 700}` }));
    }
    const started = Date.now();
    const out = countIdeas(model(...list));
    expect(Date.now() - started).toBeLessThan(3000);
    expect(out.chainsWalked).toBe(5000);
    expect(out.deadEnds).toEqual([]);
    const total = [...out.byIdea.values()].reduce((a, c) => a + c.requests.length, 0);
    expect(total).toBe(5000);
    for (const c of out.byIdea.values()) expect(c.people.size).toBeLessThanOrEqual(700);
  });
});

describe('Jira answering 429 and then succeeding', () => {
  const route = (s, ...v) => s.reduce((a, p, i) => a + p + (v[i] !== undefined ? v[i] : ''), '');
  const make = (retry = {}) => {
    const fake = createFakeJira({ projects: ['HC'] });
    const waits = [];
    const jira = createJira(fake.request, fake.route, { sleep: async () => {}, onWait: (ms) => waits.push(ms), ...retry });
    for (let i = 0; i < 3; i++) fake.addIssue('HC', { summary: `Issue ${i}`, issuetype: 'Task' });
    return { fake, jira, waits };
  };
  it('waits the time Jira asks for with Retry-After, then returns every issue', async () => {
    const { fake, jira, waits } = make();
    fake.failNext((m, p) => p.startsWith('/rest/api/3/search'), 429, false, { 'retry-after': '2' });
    const out = await jira.search({ jql: 'project = "HC"', fields: ['summary'] });
    expect(out.issues).toHaveLength(3);
    expect(waits.length).toBeGreaterThanOrEqual(1);
    expect(waits[0]).toBeGreaterThanOrEqual(2000);
  });
  it('survives three 429s in a row on the same page', async () => {
    const { fake, jira } = make();
    for (let i = 0; i < 3; i++) fake.failNext((m, p) => p.startsWith('/rest/api/3/search'), 429, false);
    expect((await jira.search({ jql: 'project = "HC"', fields: ['summary'] })).issues).toHaveLength(3);
  });
  it('survives a 503 and then a 429', async () => {
    const { fake, jira } = make();
    fake.failNext((m, p) => p.startsWith('/rest/api/3/search'), 503, false);
    fake.failNext((m, p) => p.startsWith('/rest/api/3/search'), 429, false);
    expect((await jira.search({ jql: 'project = "HC"', fields: ['summary'] })).issues).toHaveLength(3);
  });
  it('stops waiting when the time allowed is used up, and says so with the status', async () => {
    const { fake, jira } = make({ maxWaitMs: 1 });
    fake.failNext((m, p) => p.startsWith('/rest/api/3/search'), 429, true, { 'retry-after': '30' });
    await expect(jira.search({ jql: 'project = "HC"', fields: ['summary'] })).rejects.toMatchObject({ status: 429 });
  });
});
