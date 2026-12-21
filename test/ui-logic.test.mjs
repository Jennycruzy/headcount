import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { valueOf, ranking, biggestClimbs, topChanges, closedCounts, foundLine, plural, whyItGrew, initials, bornOf, dateAt, T0, T1 } = await import('../static/headcount-ui/src/model.ts');
const { queueKey, queueCounts, CONFIDENCE_WORD } = await import('../static/headcount-ui/src/logic.ts');
const { smallProject, MIN_IDEAS, MIN_LINKS, chooseDefaults, quoteJql, ideaJql } = require('../src/engine/config.js');
const { layoutPoints, layoutClusters } = require('../src/engine/layout.js');
const { hashVec } = require('./helpers/fixtures.js');

const idea = (k, o = {}) => ({ k, t: `Idea ${k}`, created: '2015-06-01', own: 1, people: 1, votes: 0, votesNotCounted: 0, ...o });

describe('the number an idea is ranked by', () => {
  it.each([
    ['people before Recover is the idea\'s own people', { own: 3, people: 9 }, 'people', false, 3],
    ['people after Recover is everyone found', { own: 3, people: 9 }, 'people', true, 9],
    ['votes before Recover are the idea\'s own votes', { votes: 40, votesNotCounted: 112 }, 'votes', false, 40],
    ['votes after Recover add the votes on closed requests', { votes: 40, votesNotCounted: 112 }, 'votes', true, 152],
    ['an idea with nothing is 0', { own: 0, people: 0 }, 'people', true, 0],
  ])('%s', (_, o, unit, recovered, expected) => {
    expect(valueOf(idea('A-1', o), unit, recovered)).toBe(expected);
  });
});

describe('the ranked list', () => {
  const ideas = [idea('A-1', { own: 5, people: 5 }), idea('A-2', { own: 1, people: 30 }), idea('A-3', { own: 4, people: 6 }), idea('A-4', { own: 4, people: 6 })];
  it('puts the most people first, and equal counts in key order', () => {
    expect(ranking(ideas, 'people', true).map((r) => r.idea.k)).toEqual(['A-2', 'A-3', 'A-4', 'A-1']);
  });
  it('before Recover the order is by each idea\'s own people', () => {
    expect(ranking(ideas, 'people', false).map((r) => r.idea.k)).toEqual(['A-1', 'A-3', 'A-4', 'A-2']);
  });
  it('rank starts at 1 and `was` is the place before Recover', () => {
    const r = ranking(ideas, 'people', true);
    expect(r.map((x) => x.rank)).toEqual([1, 2, 3, 4]);
    expect(Object.fromEntries(r.map((x) => [x.idea.k, x.was]))).toEqual({ 'A-1': 1, 'A-2': 4, 'A-3': 2, 'A-4': 3 });
  });
  it('the value shown is the one it is ranked by', () => {
    expect(ranking(ideas, 'people', true)[0]).toMatchObject({ value: 30, rank: 1, was: 4 });
    expect(ranking(ideas, 'people', false)[0]).toMatchObject({ value: 5, rank: 1, was: 1 });
  });
  it('an empty list ranks nothing', () => {
    expect(ranking([], 'people', true)).toEqual([]);
    expect(biggestClimbs([], 5)).toEqual([]);
  });
  it('the time-lapse hides ideas that are not born yet', () => {
    const lapse = [idea('A-1', { created: '2005-01-01' }), idea('A-2', { created: '2020-01-01' })];
    expect(ranking(lapse, 'people', true, 0.2).map((r) => r.idea.k)).toEqual(['A-1']);
    expect(ranking(lapse, 'people', true, 1).map((r) => r.idea.k)).toEqual(['A-1', 'A-2']);
    expect(ranking(lapse, 'people', true, 0)).toEqual([]);
  });
  it('born is clamped to 0..1 and dates round-trip', () => {
    expect(bornOf('1990-01-01')).toBe(0);
    expect(bornOf('2999-01-01')).toBe(1);
    expect(dateAt(0).getTime()).toBe(T0);
    expect(dateAt(1).getTime()).toBe(T1);
  });
  it('ranks 1,500 ideas without losing or repeating one', () => {
    const many = Array.from({ length: 1500 }, (_, i) => idea(`B-${i}`, { own: i % 7, people: (i * 13) % 101 }));
    const r = ranking(many, 'people', true);
    expect(new Set(r.map((x) => x.idea.k)).size).toBe(1500);
    for (let i = 1; i < r.length; i++) expect(r[i - 1].value).toBeGreaterThanOrEqual(r[i].value);
  });
});

describe('the biggest climbs', () => {
  const ideas = [idea('A-1', { own: 9, people: 9 }), idea('A-2', { own: 1, people: 50 }), idea('A-3', { own: 2, people: 20 }), idea('A-4', { own: 8, people: 8 })];
  it('lists only ideas that gained places, biggest climb first', () => {
    const c = biggestClimbs(ideas, 5);
    expect(c.map((x) => x.idea.k)).toEqual(['A-2', 'A-3']);
    expect(c.every((x) => x.was > x.rank)).toBe(true);
    expect(c[0].was - c[0].rank).toBeGreaterThanOrEqual(c[1].was - c[1].rank);
  });
  it('limits the list', () => {
    expect(biggestClimbs(ideas, 1)).toHaveLength(1);
  });
  it('is empty when nothing moved', () => {
    expect(biggestClimbs([idea('A-1', { own: 5, people: 5 }), idea('A-2', { own: 3, people: 3 })], 5)).toEqual([]);
  });
});

describe('what changed at the top of the list', () => {
  const ideas = [
    idea('A-1', { own: 50, people: 50 }), idea('A-2', { own: 40, people: 40 }), idea('A-3', { own: 30, people: 30 }),
    idea('A-4', { own: 20, people: 20 }), idea('A-5', { own: 1, people: 45 }),
  ];
  it('names the idea that entered and the one that dropped out', () => {
    const c = topChanges(ideas, 3);
    expect(c.entered.map((r) => [r.idea.k, r.was, r.rank])).toEqual([['A-5', 5, 2]]);
    expect(c.left.map((r) => [r.idea.k, r.was, r.rank])).toEqual([['A-3', 3, 4]]);
    expect(c.climbed).toEqual([]);
  });
  it('an idea already in the top that gained 3 places or more is a climb, not a new entry', () => {
    const c = topChanges(ideas, 5);
    expect(c.entered).toEqual([]);
    expect(c.climbed.map((r) => r.idea.k)).toEqual(['A-5']);
  });
  it('says nothing when nothing moved', () => {
    expect(topChanges(ideas.slice(0, 4), 3)).toEqual({ entered: [], climbed: [], left: [] });
  });
  it('as many ideas leave as enter', () => {
    const many = Array.from({ length: 300 }, (_, i) => idea(`B-${i}`, { own: (i * 7) % 90, people: ((i * 7) % 90) + ((i * 31) % 60) }));
    const c = topChanges(many, 10);
    expect(c.entered.length).toBe(c.left.length);
    expect(c.entered.length).toBeGreaterThan(0);
  });
});

describe('how many closed requests were added', () => {
  const r = (k, depth) => ({ k, depth });
  it('counts a request that reaches two ideas once, and the parts add up to the whole', () => {
    const c = closedCounts([{ reqs: [r('R-1', 1), r('R-2', 2)] }, { reqs: [r('R-1', 1), r('R-2', 1), r('R-3', 2)] }]);
    expect(c).toEqual({ direct: 1, chain: 2, all: 3 });
  });
  it('is zero with no requests', () => {
    expect(closedCounts([{ reqs: [] }])).toEqual({ direct: 0, chain: 0, all: 0 });
  });
});

describe('words on the screen', () => {
  it.each([
    [17, 112, 4, 0, '17 more people and 112 more votes in 4 closed requests'],
    [1, 0, 1, 0, '1 more person in 1 closed request'],
    [0, 5, 2, 0, '5 more votes in 2 closed requests'],
    [3, 0, 0, 2, '3 more people in 2 approved requests'],
    [3, 1, 2, 1, '3 more people and 1 more vote in 2 closed requests and 1 approved request'],
    [0, 0, 3, 0, ''],
    [0, 0, 0, 0, ''],
    [1234, 0, 1, 0, '1,234 more people in 1 closed request'],
  ])('found line %i people, %i votes, %i closed, %i linked', (people, votes, closed, linked, expected) => {
    expect(foundLine(people, votes, closed, linked)).toBe(expected);
  });
  it.each([[0, 'people'], [1, 'person'], [2, 'people'], [1000, 'people']])('plural %i is %s', (n, word) => {
    expect(plural(n, 'person', 'people')).toBe(`${n.toLocaleString('en-US')} ${word}`);
  });
  it.each([['ab12', 'AB'], ['z', 'Z'], ['', '']])('initials of %j are %j', (hash, out) => { expect(initials(hash)).toBe(out); });
});

describe('the morning queue keys', () => {
  const press = (key, extra = {}) => queueKey({ key, ...extra }, 3);
  it.each([['a', 'approve'], ['A', 'approve'], ['n', 'reject'], ['N', 'reject'], ['i', 'new'], ['I', 'new']])('%s does %s', (key, what) => {
    expect(press(key)).toEqual({ do: what });
  });
  it.each([['1', 0], ['2', 1], ['3', 2]])('%s picks proposal number %i', (key, index) => {
    expect(press(key)).toEqual({ do: 'pick', index });
  });
  it('picking a proposal that is not there does nothing', () => {
    expect(queueKey({ key: '3' }, 2)).toEqual({ do: null });
    expect(queueKey({ key: '1' }, 0)).toEqual({ do: null });
  });
  it.each([['metaKey'], ['ctrlKey'], ['altKey']])('%s turns every shortcut off, so the browser keeps its own', (mod) => {
    for (const k of ['a', 'n', 'i', '1']) expect(press(k, { [mod]: true })).toEqual({ do: null });
  });
  it.each([['INPUT'], ['TEXTAREA']])('typing in a %s never triggers a shortcut', (tag) => {
    for (const k of ['a', 'n', 'i', '2']) expect(press(k, { targetTag: tag })).toEqual({ do: null });
  });
  it.each(['b', 'x', 'Enter', 'Escape', '4', '0', ' ', 'ArrowDown'])('%s does nothing', (key) => {
    expect(press(key)).toEqual({ do: null });
  });
  it('counts the cards by word', () => {
    const cards = ['very likely', 'very likely', 'likely', 'check', 'check', 'check', 'no match'].map((confidence) => ({ confidence }));
    expect(queueCounts(cards)).toEqual({ 'very likely': 2, likely: 1, check: 3, 'no match': 1, total: 7 });
    expect(queueCounts([])).toEqual({ 'very likely': 0, likely: 0, check: 0, 'no match': 0, total: 0 });
  });
  it('gives every word a label and a colour class', () => {
    expect(Object.keys(CONFIDENCE_WORD).sort()).toEqual(['check', 'likely', 'no match', 'very likely']);
    expect(CONFIDENCE_WORD['very likely']).toEqual({ label: 'Very likely', cls: 'success' });
    expect(CONFIDENCE_WORD['no match'].cls).toBe('');
  });
});

describe('empty and small states', () => {
  it.each([
    [0, 0, 'No ideas yet. Headcount needs at least 10 to rank.', 'No links yet. Self-test needs at least 20.'],
    [1, 1, 'Only 1 idea. Headcount needs at least 10 to rank.', 'Only 1 link. Self-test needs at least 20.'],
    [3, 5, 'Only 3 ideas. Headcount needs at least 10 to rank.', 'Only 5 links. Self-test needs at least 20.'],
    [9, 19, 'Only 9 ideas. Headcount needs at least 10 to rank.', 'Only 19 links. Self-test needs at least 20.'],
    [10, 20, null, null],
    [500, 4000, null, null],
  ])('%i ideas and %i links', (ideas, links, ranking_, selftest) => {
    expect(smallProject({ ideas, links })).toEqual({ ranking: ranking_, selftest });
  });
  it('the floors are 10 ideas and 20 links', () => { expect([MIN_IDEAS, MIN_LINKS]).toEqual([10, 20]); });
  it('says nothing about a count it was not given', () => {
    expect(smallProject({})).toEqual({ ranking: null, selftest: null });
    expect(smallProject({ ideas: 4 }).selftest).toBeNull();
  });
  it('a project with Epics, Stories and Bugs defaults to epics as ideas', () => {
    const d = chooseDefaults([{ name: 'Epic' }, { name: 'Story' }, { name: 'Bug' }, { name: 'Sub-task', subtask: true }]);
    expect(d.ideaTypes).toEqual(['Epic']);
    expect(d.requestTypes).toEqual(['Story', 'Bug']);
  });
  it('quotes type names that hold quotes and unicode in JQL', () => {
    expect(quoteJql('Won"t Do')).toBe('"Won\\"t Do"');
    expect(quoteJql('Idée')).toBe('"Idée"');
    expect(ideaJql({ ideaTypes: ['Epic'], ideaLabel: 'headcount-idea' }, 'HC')).toBe('(labels = "headcount-idea" OR issuetype in ("Epic"))');
  });
});

describe('the map layout inputs', () => {
  const texts = ['export board to pdf file', 'pdf export of the board', 'save board as pdf', 'dark theme night mode', 'night mode dark theme site', 'dark mode theme colours'];
  it('gives one point per idea, inside the unit square, the same every time', () => {
    const v = texts.map(hashVec);
    const a = layoutPoints(v);
    expect(a).toHaveLength(texts.length);
    expect(layoutPoints(v)).toEqual(a);
    for (const p of a) { expect(Math.abs(p.x)).toBeLessThanOrEqual(1); expect(Math.abs(p.y)).toBeLessThanOrEqual(1); expect(Number.isFinite(p.x + p.y)).toBe(true); }
  });
  it.each([0, 1, 2, 3])('a map of %i ideas does not fail', (n) => {
    const out = layoutPoints(texts.slice(0, n).map(hashVec));
    expect(out).toHaveLength(n);
    for (const p of out) expect(Number.isFinite(p.x + p.y)).toBe(true);
  });
  it('labels each group from its own titles', () => {
    const { clusters, points } = layoutClusters(texts.map(hashVec), texts, { groups: 2 });
    expect(points).toHaveLength(texts.length);
    expect(clusters.length).toBeLessThanOrEqual(2);
    expect(clusters.reduce((a, c) => a + c.n, 0)).toBe(texts.length);
    for (const c of clusters) expect(c.label.length).toBeGreaterThan(0);
  });
});

describe('why an idea grew', () => {
  const idea = (reqs, own = 3, people = 8) => ({ own, people, reqs });
  it('names the people found and the closed request that still holds the most votes', () => {
    const w = whyItGrew(idea([{ k: 'A-1', t: 'Small', d: '2016-08-25', v: 1 }, { k: 'A-2', t: 'Big', d: '2003-11-18', v: 921 }]));
    expect(w).toEqual({ found: 5, closed: 2, biggest: { key: 'A-2', title: 'Big', year: '2003', votes: 921 } });
  });
  it('takes the older request when the votes are level, and says nothing when there is none', () => {
    expect(whyItGrew(idea([{ k: 'B', t: 'b', d: '2020-01-01', v: 0 }, { k: 'A', t: 'a', d: '2010-01-01', v: 0 }])).biggest.key).toBe('A');
    expect(whyItGrew(idea([])).biggest).toBeNull();
  });
  it('leaves the order of the idea\'s requests alone', () => {
    const reqs = [{ k: 'A', t: 'a', d: '2010-01-01', v: 0 }, { k: 'B', t: 'b', d: '2011-01-01', v: 5 }];
    whyItGrew(idea(reqs));
    expect(reqs.map((r) => r.k)).toEqual(['A', 'B']);
  });
});
