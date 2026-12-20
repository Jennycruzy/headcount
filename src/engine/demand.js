'use strict';
// Read-only questions about demand, shared by the Rovo actions, the MCP tools and the weekly page.
const { matchRequest, requestEmbeddingText, dot } = require('../matcher/matcher');
const { requestText } = require('./text');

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

/** One climber, with its words ready to quote. `peopleNow` is the whole count, never a gain; `peopleAdded` is the gain from the Recover. */
function climber(m, title) {
  const peopleNow = m.peopleNow != null ? m.peopleNow : m.people;
  const peopleAdded = m.added != null ? m.added : null;
  const place = m.from > m.to ? `up from place ${m.from} to place ${m.to}` : `now at place ${m.to}`;
  const says = `${m.idea}${title ? ` ${title}` : ''}: now asked by ${people(peopleNow)}, ${place}${peopleAdded ? `; this Recover found ${peopleAdded} of them` : ''}.`;
  return { idea: m.idea, title, placeFrom: m.from, placeTo: m.to, peopleNow, peopleAdded, says };
}

/**
 * What moved in the last `days` days: the requests people approved onto ideas, and the last Recover's biggest climbers.
 * Reads the stored cards and the stored run; nothing here asks Jira.
 */
async function demandShift({ store, days = 7, now = () => new Date().toISOString(), titleOf = () => null }) {
  const span = Math.max(1, Math.min(90, Number(days) || 7));
  const since = Date.parse(now()) - span * DAY;
  const approved = (await store.list('match')).map((m) => m.value).filter((m) => m.state === 'approved' && m.idea && Date.parse(m.decidedAt) >= since);
  const by = new Map();
  for (const m of approved) {
    const g = by.get(m.idea) || { idea: m.idea, requests: 0, peopleOnRequests: 0 };
    g.requests += 1; g.peopleOnRequests += m.people || 0;
    by.set(m.idea, g);
  }
  const counts = new Map((await store.list('idea_count')).map((r) => [r.id, r.value]));
  const gained = [...by.values()].map((g) => ({ ...g, title: titleOf(g.idea), peopleNow: counts.has(g.idea) ? counts.get(g.idea).people.length : null })).sort((x, y) => y.requests - x.requests || x.idea.localeCompare(y.idea));
  const runs = (await store.list('recover_run')).map((r) => r.value).sort((x, y) => String(y.finished).localeCompare(String(x.finished)));
  const last = runs[0] || null;
  const recent = last && Date.parse(last.finished) >= since ? last : null;
  const unmatched = (await store.list('match')).map((m) => m.value).filter((m) => m.state === 'proposed').length;
  return {
    ok: true, days: span, approvedRequests: approved.length, ideasGained: gained.slice(0, 10),
    lastRecover: recent ? { finished: recent.finished, requestsAdded: recent.requestsAdded, peopleAdded: recent.peopleAdded, climbers: (recent.moves || []).filter((m) => m.from > m.to).slice(0, 5).map((m) => climber(m, titleOf(m.idea))) } : null,
    stillUnmatched: unmatched,
  };
}

/** The split behind a count, in one sentence, because the numbers on the requests can add up to more than the people found there. */
function howCounted({ people, ownPeople, foundPeople }) {
  const n = (x) => `${x} ${x === 1 ? 'person' : 'people'}`;
  return `${n(people)} in total, each counted once: ${ownPeople} on the idea itself and ${foundPeople} more found only through its requests. Someone who asked in several places is in each request's own number, so those numbers can add up to more than ${foundPeople}.`;
}

module.exports = { howCounted, climber, whichIdea, repeatIdeas, demandShift, splitRequest, REPEAT_LINE };
