// Dev harness only: answers the same calls as the Forge resolver, from the bundled public data and from the output
// of the real engine (scripts/build-dev-fixtures.mjs). Never part of the production build.
import sample from '../src/generated/sample-ui.json';
import people from './generated/sample-people.json';
import out from './generated/engine-output.json';

type Any = any; // eslint-disable-line
const params = new URLSearchParams(location.search);
const state = { mode: (params.get('state') === 'first' ? null : 'sample') as null | 'sample', loadTick: params.get('state') === 'running' ? 0 : 99, recovered: params.get('recovered') === '1', approved: 0 };
let cards: Any[] = (out.queue as Any[]).slice();
const total = 965;
const undo: Record<string, Any> = {};

function counts() {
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
    ok: true, counted: true, idea: key, title: idea.t, status: idea.status, shipped: false, people: idea.people + (extra[key] || 0), ownPeople: idea.own, votes: idea.votes, votesNotCounted: idea.votesNotCounted,
    closedRequests: idea.closed, linkedRequests: extra[key] || 0, updated: '2026-12-16',
    requests: idea.reqs.map((r) => ({ key: r.k, title: r.t, url: 'https://jira.atlassian.com/browse/' + r.k, closed: true, votes: r.v, created: r.d, people: 0 })),
    rows: [...rows.entries()].map(([id, via]) => ({ id, name: null, hash: true, via })),
    undoable: Object.values(undo).filter((u: Any) => u.idea === key).map((u: Any) => ({ id: u.id, request: u.request, by: 'You', at: '2026-12-16' })), undone: [],
  };
}

const handlers: Record<string, (p: Any) => Any> = {
  workspace: () => ({ ok: true, project: 'DEMO', mode: state.mode, load: handlers.loadStatus({}) }),
  loadStatus: () => {
    if (!state.mode) return { ok: true, state: 'none', total };
    const created = Math.min(total, Math.round((state.loadTick / 6) * total));
    if (state.loadTick < 99) state.loadTick += 1;
    return { ok: true, state: created >= total ? 'done' : 'running', total, created: state.loadTick >= 99 ? total : created, closed: 0, linked: 0, errorCount: 0, errors: [] };
  },
  startSample: () => { state.mode = 'sample'; state.loadTick = 0; return { ok: true, run: 'r', total }; },
  startRecover: () => { setTimeout(() => { state.recovered = true; }, 800); return { ok: true, job: { id: 'job-recover', kind: 'recover', state: 'running' } }; },
  jobStatus: (p) => ({ ok: true, job: { id: p.id, state: 'done', result: { code: null }, progress: null, error: null } }),
  counts,
  startQueue: () => ({ ok: true, job: { id: 'job-queue', kind: 'queue', state: 'done' } }),
  queueList: () => ({ ok: true, cards }),
  approve: (p) => {
    const card = cards.find((c) => c.request === p.request)!;
    const idea = sample.ideas.find((i) => i.k === p.idea)!;
    const before = idea.people + (extra[p.idea] || 0);
    extra[p.idea] = (extra[p.idea] || 0) + 1;
    cards = cards.filter((c) => c !== card);
    const id = `${p.request}>${p.idea}`;
    undo[id] = { id, idea: p.idea, request: p.request };
    return { ok: true, idea: p.idea, peopleBefore: before, people: before + 1, votesNotCounted: idea.votesNotCounted, undoId: id };
  },
  undo: (p) => { const u = undo[p.undoId]; if (u) { extra[u.idea] -= 1; delete undo[p.undoId]; } return { ok: true, code: 'H005' }; },
  reject: (p) => {
    const card = cards.find((c) => c.request === p.request)!;
    const next = { ...card, proposals: card.proposals.filter((x: Any) => x.key !== p.idea) };
    cards = cards.map((c) => (c === card ? next : c));
    return { ok: true, card: next };
  },
  draftTitle: (p) => ({ ok: true, title: String(p.summary).replace(/[.!?\s]+$/, '') }),
  createIdea: () => ({ ok: true, idea: 'DEMO-9000', people: 1 }),
  startSelfTest: () => ({ ok: true, job: { id: 'job-self', kind: 'selftest', state: 'done', result: out.selftest } }),
  lastSelfTest: () => ({ ok: true, result: params.get('selftest') === 'none' ? null : out.selftest }),
  evidence: (p) => evidence(p.issue),
  match: (p) => ((out.demo as Any)[p.title] ?? { matches: [], confidence: 'no match', noMatch: true, ideas: 302, tookMs: 0 }),
};

export async function invoke(name: string, payload: Any = {}) {
  await new Promise((r) => setTimeout(r, 40));
  const h = handlers[name];
  if (!h) throw new Error(`no handler ${name}`);
  return JSON.parse(JSON.stringify(h(payload)));
}
