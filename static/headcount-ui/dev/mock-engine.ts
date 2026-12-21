// Dev harness only: answers the same calls as the Forge resolver, from the bundled public data and from the output
// of the real engine (scripts/build-dev-fixtures.mjs). Never part of the production build.
import sample from '../src/generated/sample-ui.json';
import people from './generated/sample-people.json';
import out from './generated/engine-output.json';

type Any = any; // eslint-disable-line
const params = new URLSearchParams(location.search);
const LOAD_MS = 9000; // the pretend load takes 9 s, so the streaming can be watched
const weekly: { space: string; last: null | { week: string; state: string; title: string; space: string } } = { space: '', last: null };
const small = params.get('small') === '1'; // a project of 3 ideas and 1 link
const state = { mode: (params.get('state') === 'first' ? null : small ? 'own' : 'sample') as null | 'sample' | 'own', loadStart: params.get('state') === 'running' ? performance.now() : -1, recovered: params.get('recovered') === '1', approved: 0 };
const summary = { decided: 0, matchedPublic: 0 };
let cards: Any[] = (out.queue as Any[]).slice();
const total = 940;
const undo: Record<string, Any> = {};

const smallIdeas = [{ k: 'ZEN-1', t: 'Dark theme for the customer portal', x: -0.4, y: 0.2, c: 0, people: 2 }, { k: 'ZEN-2', t: 'Export reports to a spreadsheet', x: 0.3, y: -0.3, c: 1, people: 1 }, { k: 'ZEN-3', t: 'Remind customers before an invoice is late', x: 0.5, y: 0.4, c: 2, people: 1 }];
function counts() {
  if (small) return {
    ok: true, mode: 'own', config: { ideaTypes: ['Epic'], requestTypes: ['Story', 'Bug'], linkTypes: ['Duplicate', 'Relates'] },
    notes: { ranking: 'Only 3 ideas. Headcount needs at least 10 to rank.', selftest: 'Only 1 link. Self-test needs at least 20.' },
    ideas: smallIdeas.map((i) => ({ key: i.k, source: null, people: i.people, own: 1, votes: 0, votesNotCounted: 0, closed: 0, linked: i.people - 1 })),
    lastRecover: { id: 'r1', ideas: 3, requestsAdded: 1, peopleAdded: 1, deadEnds: [], propertyFailures: [] },
  };
  if (!state.recovered) return { ok: true, mode: state.mode, ideas: [], lastRecover: null };
  return {
    ok: true, mode: state.mode,
    ideas: sample.ideas.map((i) => ({ key: i.k, source: i.k, people: i.people + (extra[i.k] || 0), own: i.own, votes: i.votes, votesNotCounted: i.votesNotCounted, closed: i.closed, linked: 0 })),
    lastRecover: { id: 'r1', ideas: sample.ideas.length, requestsAdded: out.recover.requestsAdded, peopleAdded: out.recover.peopleAdded, deadEnds: [], propertyFailures: [] },
  };
}
const extra: Record<string, number> = {};

function evidence(key: string) {
  const idea = sample.ideas.find((i) => i.k === key);
  if (!idea || !state.recovered) return { ok: true, counted: false, idea: key };
  const p = (people as Any)[key];
  const rows = new Map<string, Any[]>();
  const add = (id: string, via: Any) => { if (!rows.has(id)) rows.set(id, []); rows.get(id)!.push(via); };
  if (p.r) add(p.r, { request: key, role: 'filed the idea', url: 'https://jira.atlassian.com/browse/' + key, date: idea.created });
  p.m.forEach((m: string) => add(m, { request: key, role: 'commented on the idea', url: 'https://jira.atlassian.com/browse/' + key, date: idea.created }));
  p.reqs.forEach((r: Any) => { const info = idea.reqs.find((x) => x.k === r.k)!; if (r.r) add(r.r, { request: r.k, role: 'filed a request', url: 'https://jira.atlassian.com/browse/' + r.k, date: info.d }); r.m.forEach((m: string) => add(m, { request: r.k, role: 'commented on a request', url: 'https://jira.atlassian.com/browse/' + r.k, date: info.d })); });
  return {
    ok: true, counted: true, idea: key, title: idea.t, status: idea.status, shipped: false, people: idea.people + (extra[key] || 0), ownPeople: idea.own, foundPeople: idea.people - idea.own + (extra[key] || 0), votes: idea.votes, votesNotCounted: idea.votesNotCounted, votesOnClosed: idea.votesNotCounted, votesOnLinked: 0,
    closedRequests: idea.closed, linkedRequests: extra[key] || 0, updated: '2026-12-16',
    requests: idea.reqs.map((r) => ({ key: r.k, title: r.t, url: 'https://jira.atlassian.com/browse/' + r.k, closed: true, votes: r.v, created: r.d, people: 0 })),
    rows: [...rows.entries()].map(([id, via]) => ({ id, name: null, hash: true, onIdea: via.some((v: Any) => v.request === key), via })),
    undoable: Object.values(undo).filter((u: Any) => u.idea === key).map((u: Any) => ({ id: u.id, request: u.request, by: 'You', at: '2026-12-16' })), undone: [],
  };
}

// ?slowqueue=1: two cards are ready and the rest are matched while the page is open.
const slow = params.get('slowqueue') === '1';
let slowFrom = 0;
const slowNow = () => slow && (!slowFrom || performance.now() - slowFrom < 6000);
const handlers: Record<string, (p: Any) => Any> = {
  layout: () => ({ ok: true, points: smallIdeas.map((i) => ({ key: i.k, title: i.t, x: i.x, y: i.y, c: i.c })), clusters: smallIdeas.map((i) => ({ id: i.c, label: i.t.split(' ').slice(0, 2).join(' '), x: i.x, y: i.y, r: 0.2, n: 1 })) }),
  workspace: () => ({ ok: true, project: 'DEMO', mode: state.mode, load: handlers.loadStatus({}) }),
  loadStatus: () => {
    if (!state.mode) return { ok: true, state: 'none', total };
    const f = state.loadStart < 0 ? 1 : Math.min(1, (performance.now() - state.loadStart) / LOAD_MS);
    const created = Math.round(f * total);
    return { ok: true, state: f >= 1 ? 'done' : 'running', total, created, closed: 0, linked: 0, errorCount: 0, errors: [] };
  },
  startSample: () => { state.mode = 'sample'; state.loadStart = performance.now(); return { ok: true, run: 'r', total }; },
  startRecover: () => { setTimeout(() => { state.recovered = true; }, 800); return { ok: true, job: { id: 'job-recover', kind: 'recover', state: 'running' } }; },
  jobStatus: (p) => ({ ok: true, job: { id: p.id, state: p.id === 'job-queue' && slowNow() ? 'running' : 'done', result: { code: null, graph: params.get('graph') === '1' ? { ok: true, written: 1204, total: 1204, partial: false, code: null } : null }, progress: null, error: null } }),
  counts,
  startQueue: () => { slowFrom = performance.now(); return { ok: true, job: { id: 'job-queue', kind: 'queue', state: slow ? 'running' : 'done' } }; },
  queueList: () => ({ ok: true, cards: slowNow() ? cards.slice(-2) : cards, summary: { ...summary }, note: small ? 'Only 3 ideas. Headcount needs at least 10 to rank.' : null }),
  approve: (p) => {
    const card = cards.find((c) => c.request === p.request)!;
    const idea = sample.ideas.find((i) => i.k === p.idea)!;
    const before = idea.people + (extra[p.idea] || 0);
    extra[p.idea] = (extra[p.idea] || 0) + 1;
    cards = cards.filter((c) => c !== card);
    const id = `${p.request}>${p.idea}`;
    undo[id] = { id, idea: p.idea, request: p.request, card, before: { ...summary } };
    const held = (people as Any)[`held:${p.request}`];
    let answer = null;
    if (held) { const ans = sample.ideas.find((i) => i.k === held.answer)!; answer = { key: ans.k, source: ans.k, title: ans.t, url: 'https://jira.atlassian.com/browse/' + ans.k, matched: ans.k === p.idea }; summary.decided += 1; if (answer.matched) summary.matchedPublic += 1; }
    return { ok: true, idea: p.idea, peopleBefore: before, people: before + 1, votesNotCounted: idea.votesNotCounted, undoId: id, answer };
  },
  undo: (p) => { const u = undo[p.undoId]; if (u) { extra[u.idea] -= 1; cards = [u.card, ...cards]; Object.assign(summary, u.before); delete undo[p.undoId]; } return { ok: true, code: 'H005' }; },
  reject: (p) => {
    const card = cards.find((c) => c.request === p.request)!;
    const next = { ...card, proposals: card.proposals.filter((x: Any) => x.key !== p.idea) };
    cards = cards.map((c) => (c === card ? next : c));
    return { ok: true, card: next };
  },
  draftTitle: (p) => ({ ok: true, title: String(p.summary).replace(/[.!?\s]+$/, '') }),
  createIdea: () => ({ ok: true, idea: 'DEMO-9000', people: 1 }),
  startSelfTest: () => ({ ok: true, job: { id: 'job-self', kind: 'selftest', state: 'done', result: out.selftest } }),
  lastSelfTest: () => ({ ok: true, result: small ? { n: 1, tooFew: true, needed: 20, message: 'Only 1 link. Self-test needs at least 20.', misses: [], rows: [] } : params.get('selftest') === 'none' ? null : out.selftest }),
  getSettings: () => ({ ok: true, project: 'DEMO', weeklySpace: weekly.space, lastWeekly: weekly.last, graphConnected: params.get('graph') === '1', jql: 'headcountPeople > 10 ORDER BY headcountPeople DESC' }),
  topDemand: (p) => (!p.project && new URLSearchParams(location.search).has('many') ? { ok: false, code: 'which-project', message: 'Headcount has counts in DEMO, HC. Choose the project in the macro settings.', projects: ['DEMO', 'HC'] } : { ok: true, project: p.project || 'DEMO', mode: 'sample', total: 302, rows: [...sample.ideas].sort((a, b) => b.people - a.people).slice(0, Number(p.limit) || 10).map((i) => ({ key: i.k, title: i.t, people: i.people, requests: i.closed })) }),
  adminOverview: () => ({ ok: true, graphConnected: params.get('graph') === '1', jql: 'headcountPeople > 10 ORDER BY headcountPeople DESC', projects: [{ project: 'DEMO', mode: 'sample', weeklySpace: weekly.space, lastWeekly: weekly.last }, { project: 'SUP', mode: 'own', weeklySpace: '', lastWeekly: null }] }),
  saveSettings: (p) => { weekly.space = String(p.weeklySpace || '').trim(); return { ok: true, project: 'DEMO', weeklySpace: weekly.space, lastWeekly: weekly.last }; },
  writeWeekly: () => { if (!weekly.space) return { ok: false, code: 'no-space', message: 'Pick the Confluence space for the weekly page in Settings first.' }; if (weekly.space === 'NOPE') return { ok: false, code: 'unknown-space', message: 'Confluence has no space with the key NOPE. Check the key in Settings.' }; weekly.last = { week: '2026-W51', state: 'written', title: 'Demand this week in DEMO, week of 2026-12-14', space: weekly.space }; return { ok: true, pageId: '12345', title: weekly.last.title }; },
  projectShape: () => ({
    ok: true, project: 'DEMO', minIdeas: 10, minLinks: 20, saved: null, linkTypes: ['Duplicate', 'Relates'],
    types: [{ name: 'Epic', subtask: false, issues: 39 }, { name: 'Story', subtask: false, issues: 84 }, { name: 'Bug', subtask: false, issues: 36 }, { name: 'Task', subtask: false, issues: 0 }, { name: 'Subtask', subtask: true, issues: 0 }],
    defaults: { ideaTypes: ['Epic'], requestTypes: ['Story', 'Bug', 'Task'], linkTypes: ['Duplicate', 'Relates'] },
  }),
  saveConfig: () => ({ ok: true, job: { id: 'job-index', state: 'done' } }),
  repeatIdeas: () => ({ ok: true, line: 0.9, found: 2, pairs: [
    { a: { key: 'JRACLOUD-87269', title: sample.ideas.find((i) => i.k === 'JRACLOUD-87269')?.t ?? 'Search and filter issues', people: 42 }, b: { key: 'JRACLOUD-41460', title: 'Search and filter issues by a saved filter', people: 6 }, similarity: 0.94 },
    { a: { key: 'JRACLOUD-82832', title: 'Export boards to PDF', people: 11 }, b: { key: 'JRACLOUD-60112', title: 'Export a board as a PDF file', people: 3 }, similarity: 0.91 },
  ] }),
  mergePreview: (p) => ({
    ok: true, keep: { key: p.keep, title: 'Search and filter issues', people: p.keep === 'JRACLOUD-87269' ? 42 : 6 }, other: { key: p.other, title: 'Search and filter issues by a saved filter', people: p.keep === 'JRACLOUD-87269' ? 6 : 42 },
    moves: [
      { request: 'JRACLOUD-70231', title: 'Filter by saved filter name', type: 'Duplicate', alsoOnKeep: false, people: 2, closed: true },
      { request: 'JRACLOUD-70388', title: 'Search the saved filters list', type: 'Duplicate', alsoOnKeep: false, people: 1, closed: true },
      { request: 'JRACLOUD-71002', title: 'Find issues using last week\'s filter', type: 'Relates', alsoOnKeep: true, people: 1, closed: false },
    ],
    link: { from: p.other, to: p.keep, says: `${p.other} duplicates ${p.keep}` }, peopleBefore: 42, peopleAfter: 47, peopleGained: 5, requestsAfter: 31,
    closeNote: `${p.other} stays open unless you tick "Close ${p.other}". It is hidden from the ranking and from matches either way.`,
  }),
  mergeIdeas: (p) => ({ ok: true, keep: p.keep, other: p.other, moved: 3, peopleBefore: 42, people: 47, closed: !!p.close, undoId: 'merge-1', failures: [] }),
  mergeUndo: () => ({ ok: true }),
  evidence: (p) => evidence(p.issue),
  match: (p) => ((out.demo as Any)[p.title] ?? { matches: [], confidence: 'no match', noMatch: true, ideas: 302, tookMs: 0 }),
};

export async function invoke(name: string, payload: Any = {}) {
  await new Promise((r) => setTimeout(r, 40));
  const h = handlers[name];
  if (!h) throw new Error(`no handler ${name}`);
  return JSON.parse(JSON.stringify(h(payload)));
}
