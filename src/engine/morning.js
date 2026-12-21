'use strict';
// The morning queue: open requests with no link to an idea get matched (top 3 and a word). A person approves,
// picks another idea, says "not a match", or starts a new idea. Nothing is linked before that.
const { pool } = require('./pool');
const { HeadcountError } = require('./codes');
const { matchRequest, requestEmbeddingText } = require('../matcher/matcher');
const { packVector, unpackVector } = require('../matcher/vectors');
const { SOURCE_PROPERTY, IDEA_LABEL, toIssue, toRecord, toProperty, addRequest, parentsOf } = require('./counting');
const { writeLink, removeLinks } = require('./links');
const { requestText, draftIdeaTitle, withTimeout } = require('./text');
const { readIssues, countProject } = require('./recover');

const ORDER = { 'very likely': 0, likely: 1, check: 2, 'no match': 3 };
const MATCH_TIMEOUT_MS = 20000;

const proposalOf = (m) => ({ key: m.key, title: m.title, score: Math.round(m.score * 1000) / 1000 });

/** Open requests that have no link to an idea and no card yet. */
async function findCandidates({ jira, store, project, config = null }) {
  const { issues } = await jira.search({
    jql: `project = "${project}" AND statusCategory != Done`,
    fields: ['summary', 'description', 'status', 'labels', 'issuelinks', 'issuetype', 'reporter', 'votes', 'comment', 'created'],
    properties: [SOURCE_PROPERTY],
  });
  const have = new Set((await store.list('match')).map((m) => m.id));
  const out = [];
  for (const raw of issues) {
    const issue = toIssue(raw, { config });
    if (!issue.isRequest || parentsOf(issue).length || have.has(issue.key)) continue;
    out.push({ issue, description: raw.fields.description });
  }
  return out;
}

/**
 * Matches the requests that have no card yet and stores one card each.
 * A request that takes the matcher too long is left for the next run (H002).
 */
async function buildQueue({ jira, store, embedder, index, project, config = null, now = () => new Date().toISOString(), limit = 200, timeoutMs = MATCH_TIMEOUT_MS, answers = new Map() }) {
  if (!index.docs.length) throw new HeadcountError('H004', project);
  const candidates = (await findCandidates({ jira, store, project, config })).slice(0, limit);
  const rejected = new Map((await store.list('rejected')).map((r) => [r.id, new Set(r.value)]));
  let matched = 0;
  let timedOut = 0;
  for (const { issue, description } of candidates) {
    const req = requestText(issue.summary, description);
    try {
      const [q] = await withTimeout(embedder.embed([requestEmbeddingText(req)]), timeoutMs, () => new HeadcountError('H002', issue.key));
      const result = matchRequest(index, req, q, { top: 3, exclude: rejected.get(issue.key) || null });
      await store.set('match', issue.key, {
        request: issue.key, title: issue.summary, text: req.text, project,
        sourceUrl: issue.url || null, created: issue.created, votes: issue.votes, people: issue.people.length,
        proposals: result.matches.map(proposalOf), confidence: result.confidence, noMatch: result.noMatch,
        draft: draftIdeaTitle(issue.summary), qvec: packVector(q), state: 'proposed', at: now(),
        publicStatus: issue.source ? (answers.has(issue.key) ? 'closed' : 'open') : null, answer: answers.get(issue.key) || null,
      });
      matched += 1;
    } catch (e) {
      if (e instanceof HeadcountError && e.code === 'H002') timedOut += 1; else throw e;
    }
  }
  return { matched, timedOut, remaining: Math.max(0, candidates.length - matched - timedOut) };
}

/** The cards waiting for a person, best first. */
async function listQueue({ store, project }) {
  const cards = (await store.list('match')).map((m) => m.value).filter((m) => m.state === 'proposed' && m.project === project);
  cards.sort((a, b) => ORDER[a.confidence] - ORDER[b.confidence] || (b.proposals[0] ? b.proposals[0].score : 0) - (a.proposals[0] ? a.proposals[0].score : 0));
  return cards.map(({ qvec, answer, ...rest }) => rest);
}

/** How many decided cards had a public answer, and how many of those a person matched to it. */
async function queueSummary({ store, project }) {
  const all = (await store.list('match')).map((m) => m.value).filter((m) => m.project === project && m.state === 'approved' && m.answer);
  return { decided: all.length, matchedPublic: all.filter((m) => m.idea === m.answer.idea).length };
}

/** What a person learns after deciding on a card that has a public answer. */
const answerFor = (card, ideaKey) => (card.answer ? { key: card.answer.idea, source: card.answer.source, title: card.answer.title, url: card.answer.url || null, matched: card.answer.idea === ideaKey } : null);

async function loadRecord(store, jira, ideaKey, now, config = null) {
  const stored = await store.get('idea_count', ideaKey);
  if (stored) return stored;
  const { issues } = await readIssues({ jira, projects: [ideaKey.split('-')[0]], config });
  const { records } = countProject(issues, now);
  const found = records.find((r) => r.idea === ideaKey);
  if (!found) throw new HeadcountError('H004', ideaKey);
  return found;
}

/** The "People asking" field of one idea. Jira fills it again when the idea is opened, so a miss here is not an error. */
async function writeAskingOf(jira, record) {
  try {
    const fieldId = await jira.askingField();
    if (fieldId) await jira.setAsking(fieldId, [{ id: await jira.issueId(record.idea), people: record.people.length }]);
  } catch (e) { console.warn(`People asking field not written: ${e.message}`); }
}

async function writeCountProperty(jira, record) {
  const value = toProperty(record);
  await writeAskingOf(jira, record);
  try {
    await jira.setProperty(record.idea, 'headcount', value);
    const back = await jira.getProperty(record.idea, 'headcount');
    if (!back || back.people !== value.people) throw new Error('read back differs');
    return true;
  } catch (e) { return false; }
}

/** Approve: write the link as the person, add the request's people to the idea, remember how to undo it. */
async function approve({ jira, userJira, store, requestKey, ideaKey, by, config = null, now = () => new Date().toISOString() }) {
  const card = await store.get('match', requestKey);
  if (!card) throw new Error(`No card for ${requestKey}`);
  if (card.state === 'approved' && card.idea === ideaKey) return { ok: true, already: true, idea: ideaKey, undoId: card.undoId, answer: answerFor(card, ideaKey) };
  const at = now();
  const before = await loadRecord(store, jira, ideaKey, at, config);
  const link = await writeLink({ jira: userJira, requestKey, ideaKey, approval: { by, at, via: 'queue' } });
  const { issues } = await jira.search({ jql: `key = "${requestKey}"`, fields: ['summary', 'status', 'labels', 'issuelinks', 'issuetype', 'reporter', 'votes', 'comment', 'created'], properties: [SOURCE_PROPERTY] });
  const request = toIssue(issues[0], { config });
  const after = addRequest(before, request, at);
  const undoId = `${requestKey}:${ideaKey}:${at}`;
  // The way back is saved first: if a later write fails, the count is unchanged and approving again finishes the job.
  await store.set('undo', undoId, { id: undoId, request: requestKey, idea: ideaKey, before, after, linkId: link.id, by, at, project: card.project });
  await store.set('link_vec', `${card.project}:${requestKey}`, { idea: ideaKey, request: requestKey, title: card.title, vec: card.qvec });
  await store.set('idea_count', ideaKey, after);
  await store.set('match', requestKey, { ...card, state: 'approved', idea: ideaKey, by, undoId, decidedAt: at });
  const saved = await writeCountProperty(jira, after);
  const out = { ok: true, idea: ideaKey, peopleBefore: before.people.length, people: after.people.length, votesNotCounted: after.votesOnClosed + after.votesOnLinked, undoId, answer: answerFor(card, ideaKey) };
  if (!saved) { out.code = 'H003'; }
  return out;
}

/** Undo: remove the link and put the counts back exactly as they were. */
async function undo({ jira, userJira, store, undoId, config = null, now = () => new Date().toISOString() }) {
  const u = await store.get('undo', undoId);
  if (!u) throw new Error('Nothing to undo');
  await removeLinks({ jira: userJira, requestKey: u.request, ideaKey: u.idea });
  const current = await store.get('idea_count', u.idea);
  let restored;
  // A count saved before the approval that already holds the request (an earlier try stopped halfway) is not the way back: count again.
  if (current && !u.before.requests.includes(u.request) && JSON.stringify(current) === JSON.stringify(u.after)) {
    restored = u.before;
  } else {
    const { issues } = await readIssues({ jira, projects: [u.idea.split('-')[0]], config });
    restored = countProject(issues, now()).records.find((r) => r.idea === u.idea) || u.before;
  }
  await store.set('idea_count', u.idea, restored);
  await writeCountProperty(jira, restored);
  const card = await store.get('match', u.request);
  if (card) await store.set('match', u.request, { ...card, state: 'proposed', idea: undefined, undoId: undefined, undone: true });
  await store.delete('link_vec', `${u.project}:${u.request}`);
  await store.delete('undo', undoId);
  await store.set('undo_log', undoId, { id: undoId, idea: u.idea, request: u.request, at: now() });
  return { ok: true, code: 'H005', idea: u.idea, people: restored.people.length };
}

/** "Not a match": remember the pair and show the next best idea, never the same one again. */
async function reject({ store, index, requestKey, ideaKey }) {
  const card = await store.get('match', requestKey);
  if (!card) throw new Error(`No card for ${requestKey}`);
  const list = new Set((await store.get('rejected', requestKey)) || []);
  list.add(ideaKey);
  await store.set('rejected', requestKey, [...list]);
  const result = matchRequest(index, { title: card.title, text: card.text }, unpackVector(card.qvec), { top: 3, exclude: list });
  const next = { ...card, proposals: result.matches.map(proposalOf), confidence: result.confidence, noMatch: result.noMatch };
  await store.set('match', requestKey, next);
  const { qvec, ...rest } = next;
  return { ok: true, card: rest };
}

/** "New idea": create the idea from the request, link the request to it, and count the request's people on it. */
async function newIdea({ jira, userJira, store, embedder, requestKey, title, ideaType, by, config = null, now = () => new Date().toISOString() }) {
  const card = await store.get('match', requestKey);
  if (!card) throw new Error(`No card for ${requestKey}`);
  const at = now();
  const ideaKey = await userJira.createIssue(card.project, ideaType, { summary: title, description: `Started from ${requestKey}.`, labels: [IDEA_LABEL] });
  const [vec] = await embedder.embed([title]);
  await store.set('idea_extra', `${card.project}:${ideaKey}`, { key: ideaKey, title, vec: packVector(vec) });
  const link = await writeLink({ jira: userJira, requestKey, ideaKey, approval: { by, at, via: 'new idea' } });
  const { issues } = await jira.search({ jql: `key = "${requestKey}"`, fields: ['summary', 'status', 'labels', 'issuelinks', 'issuetype', 'reporter', 'votes', 'comment', 'created'], properties: [SOURCE_PROPERTY] });
  const request = toIssue(issues[0], { config });
  const empty = { idea: ideaKey, own: new Set(), people: new Set(), votes: 0, votesOnClosed: 0, votesOnLinked: 0, requests: [], closed: 0, linkedOpen: 0 };
  const record = addRequest(toRecord(empty, at), request, at);
  await store.set('idea_count', ideaKey, record);
  await store.set('match', requestKey, { ...card, state: 'approved', idea: ideaKey, by, decidedAt: at, linkId: link.id });
  await writeCountProperty(jira, record);
  return { ok: true, idea: ideaKey, people: record.people.length, answer: answerFor(card, ideaKey) };
}

module.exports = { loadRecord, writeCountProperty, buildQueue, listQueue, queueSummary, approve, undo, reject, newIdea, findCandidates, ORDER, MATCH_TIMEOUT_MS };
