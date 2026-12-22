'use strict';
// Read-only questions about demand, shared by the Rovo actions, the MCP tools and the weekly page.
const { matchRequest, requestEmbeddingText, dot } = require('../matcher/matcher');
const { requestText } = require('./text');
const { rankMoves } = require('./recover');

const DAY = 86400000;
const REPEAT_LINE = 0.9;

/** Splits a pasted request into the title and the text the matcher reads. */
function splitRequest(raw) {
  const text = String(raw || '').replace(/\r/g, '').trim();
  const [first, ...rest] = text.split('\n');
  return { title: first.trim().slice(0, 300), text: rest.join(' ').replace(/\s+/g, ' ').trim().slice(0, 300) };
}

/**
 * The top 3 ideas for a request, each with the people counted on it and the confidence word. Writes nothing.
 * `request` is either { key } (a request on the site) or { text }.
 */
async function whichIdea({ index, embedder, store, request, jira }) {
  let req = null;
  let key = null;
  if (request.key) {
    const { issues } = await jira.search({ jql: `key = "${String(request.key).replace(/[^A-Za-z0-9-]/g, '')}"`, fields: ['summary', 'description'] });
    if (!issues.length) return { ok: false, code: 'unknown-request', message: `There is no request ${request.key} in this site.` };
    key = issues[0].key;
    req = requestText(issues[0].fields.summary, issues[0].fields.description);
  } else {
    req = splitRequest(request.text);
  }
  if (!req.title) return { ok: false, code: 'empty-request', message: 'Give a request key or the request text.' };
  const [q] = await embedder.embed([requestEmbeddingText(req)]);
  const result = matchRequest(index, req, q, { top: 3 });
  const counts = new Map((await store.list('idea_count')).map((r) => [r.id, r.value]));
  return {
    ok: true, request: key, confidence: result.confidence, noMatch: result.noMatch,
    matches: result.matches.map((m) => ({ key: m.key, title: m.title, score: Math.round(m.score * 1000) / 1000, people: counts.has(m.key) ? counts.get(m.key).people.length : null })),
  };
}

/** Pairs of open ideas whose titles read almost the same. Writes nothing. */
function repeatIdeas({ index, limit = 10, line = REPEAT_LINE }) {
  const docs = index.docs;
  const pairs = [];
  for (let a = 0; a < docs.length; a++) {
    for (let b = a + 1; b < docs.length; b++) {
      const s = dot(docs[a].titleVec, docs[b].titleVec);
      if (s >= line) pairs.push({ a: { key: docs[a].key, title: docs[a].title }, b: { key: docs[b].key, title: docs[b].title }, similarity: Math.round(s * 1000) / 1000 });
    }
  }
  pairs.sort((x, y) => y.similarity - x.similarity);
  return { ok: true, line, found: pairs.length, pairs: pairs.slice(0, limit) };
}

const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** One climber, with its words ready to quote. `peopleNow` is the whole count, never a gain; `peopleAdded` is how many of them came only through its requests. */
function climber(m, title) {
  const peopleNow = m.peopleNow != null ? m.peopleNow : m.people;
  const peopleAdded = m.added != null ? m.added : null;
  const place = m.from > m.to ? `up from place ${m.from} to place ${m.to}` : `now at place ${m.to}`;
  const says = `${m.idea}${title ? ` ${title}` : ''}: now asked by ${people(peopleNow)}, ${place}${peopleAdded ? `; ${peopleAdded} of them found through its requests` : ''}.`;
  return { idea: m.idea, title, placeFrom: m.from, placeTo: m.to, peopleNow, peopleAdded, says };
}

/**
 * What moved in the last `days` days: the requests people approved onto ideas, and what the counts did to the ranking.
 * The totals and the places are worked out from the counts as they stand now, so a second Recover does not read as "0 added".
 * `projects` are the projects that are counted together, `tie` is the key order for ideas with equal counts, and
 * `waiting` says how many open requests have no card in the queue yet.
 */
async function demandShift({ store, days = 7, now = () => new Date().toISOString(), titleOf = () => null, project = null, projects = null, tie, waiting = async () => 0 }) {
  const span = Math.max(1, Math.min(90, Number(days) || 7));
  const since = Date.parse(now()) - span * DAY;
  const inScope = (key) => !projects || projects.includes(String(key).replace(/-[^-]*$/, ''));
  const cards = (await store.list('match')).map((m) => m.value).filter((m) => !project || m.project === project);
  const approved = cards.filter((m) => m.state === 'approved' && m.idea && Date.parse(m.decidedAt) >= since);
  const by = new Map();
  for (const m of approved) {
    const g = by.get(m.idea) || { idea: m.idea, requests: 0, peopleOnRequests: 0 };
    g.requests += 1; g.peopleOnRequests += m.people || 0;
    by.set(m.idea, g);
  }
  const records = (await store.list('idea_count')).map((r) => r.value).filter((r) => inScope(r.idea));
  const counts = new Map(records.map((r) => [r.idea, r]));
  const gained = [...by.values()].map((g) => ({ ...g, title: titleOf(g.idea), peopleNow: counts.has(g.idea) ? counts.get(g.idea).people.length : null })).sort((x, y) => y.requests - x.requests || x.idea.localeCompare(y.idea));
  const runs = (await store.list('recover_run')).map((r) => r.value).filter((r) => !projects || !r.projects || r.projects.some((p) => projects.includes(p))).sort((x, y) => String(y.finished).localeCompare(String(x.finished)));
  const recent = runs[0] && Date.parse(runs[0].finished) >= since ? runs[0] : null;
  let lastRecover = null;
  if (recent) {
    const up = rankMoves(records, tie).filter((m) => m.change > 0).sort((a, b) => b.change - a.change || a.to - b.to);
    const say = (m) => climber(m, titleOf(m.idea));
    lastRecover = {
      finished: recent.finished,
      requestsCounted: new Set(records.flatMap((r) => r.requests || [])).size,
      peopleFound: records.reduce((a, r) => a + r.people.length - r.ownPeople, 0),
      newInTop10: up.filter((m) => m.from > 10 && m.to <= 10).sort((a, b) => a.to - b.to).map(say),
      climbers: up.slice(0, 5).map(say),
    };
  }
  // A request waits when it has a card nobody decided, or no card yet. When Jira cannot say, the number is left out, not guessed.
  const noCard = await waiting().catch(() => null);
  return {
    ok: true, days: span, approvedRequests: approved.length, ideasGained: gained.slice(0, 10), lastRecover,
    stillUnmatched: noCard == null ? null : cards.filter((m) => m.state === 'proposed').length + noCard,
  };
}

/** Why the numbers on the requests add up to more than the people found there: said with the real numbers when they do. */
function overlap(foundPeople, requests) {
  const sum = requests.reduce((n, r) => n + (r.people || 0), 0);
  return sum > foundPeople ? ` The requests show ${sum} people between them; ${sum - foundPeople} of those are repeats, people who had already asked on the idea or on another request, and are not counted twice.` : '';
}

/** The split behind a count, in one sentence, because the numbers on the requests can add up to more than the people found there. */
function howCounted({ people, ownPeople, foundPeople, requests = [] }) {
  const n = (x) => `${x} ${x === 1 ? 'person' : 'people'}`;
  return `${n(people)} in total, each counted once: ${ownPeople} on the idea itself and ${foundPeople} more found only through its requests.${overlap(foundPeople, requests)}`;
}

/** Why votes are never added to people. Said with the number, so nobody adds the two. */
const votesNote = (votes) => (votes ? `${votes} votes on its requests are kept apart and not added to the people: Jira does not say who voted, so a voter may already be counted.` : null);

module.exports = { howCounted, votesNote, climber, whichIdea, repeatIdeas, demandShift, splitRequest, REPEAT_LINE };
