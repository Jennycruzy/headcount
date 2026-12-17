'use strict';
// The evidence behind one idea: every person, the requests they came through, and the undo history.
const { SOURCE_PROPERTY, toIssue } = require('./counting');
const { chunks } = require('./pool');

const looksLikeHash = (id) => /^[0-9a-f]{12}$/.test(id);

async function getEvidence({ jira, store, ideaKey, config = null, withNames = true }) {
  const record = await store.get('idea_count', ideaKey);
  if (!record) return { ok: true, counted: false, idea: ideaKey };
  const keys = [ideaKey, ...record.requests];
  const issues = new Map();
  for (const part of chunks(keys, 50)) {
    const { issues: raw } = await jira.search({ jql: `key in (${part.map((k) => `"${k}"`).join(',')})`, fields: ['summary', 'status', 'labels', 'issuelinks', 'issuetype', 'reporter', 'votes', 'comment', 'created', 'resolutiondate'], properties: [SOURCE_PROPERTY] });
    for (const r of raw) issues.set(r.key, { ...toIssue(r, { config }), statusName: r.fields.status && r.fields.status.name });
  }
  const idea = issues.get(ideaKey);
  const people = new Map();
  const add = (id, via) => { if (!people.has(id)) people.set(id, []); people.get(id).push(via); };
  const sourceUrl = (i) => (i.source ? i.source.url : null);
  if (idea) {
    if (idea.reporter) add(idea.reporter, { request: ideaKey, role: 'filed the idea', url: sourceUrl(idea), date: idea.created });
    idea.commenters.forEach((c) => add(c, { request: ideaKey, role: 'commented on the idea', url: sourceUrl(idea), date: idea.created }));
  }
  const requests = [];
  for (const k of record.requests) {
    const r = issues.get(k);
    if (!r) continue;
    requests.push({ key: k, title: r.summary, url: sourceUrl(r), closed: r.done, votes: r.votes, created: r.created, people: r.people.length });
    if (r.reporter) add(r.reporter, { request: k, role: 'filed a request', url: sourceUrl(r), date: r.created });
    r.commenters.forEach((c) => add(c, { request: k, role: 'commented on a request', url: sourceUrl(r), date: r.created }));
  }
  const ids = [...people.keys()];
  const names = withNames ? await jira.people(ids.filter((i) => !looksLikeHash(i)).slice(0, 100)) : {};
  // A person is "on the idea" when they filed it or commented on it; everyone else was found in a request.
  const rows = ids.map((id) => ({ id, name: names[id] || null, hash: looksLikeHash(id), onIdea: people.get(id).some((v) => v.request === ideaKey), via: people.get(id) }));
  const undoable = (await store.list('undo')).map((u) => u.value).filter((u) => u.idea === ideaKey).map((u) => ({ id: u.id, request: u.request, by: u.by, at: u.at }));
  const undone = (await store.list('undo_log')).map((u) => u.value).filter((u) => u.idea === ideaKey).map((u) => ({ id: u.id, request: u.request, at: u.at }));
  return {
    ok: true, counted: true, idea: ideaKey, title: idea ? idea.summary : ideaKey, status: idea ? idea.statusName : null,
    shipped: !!(idea && idea.done),
    people: record.people.length, ownPeople: record.ownPeople, foundPeople: record.people.length - record.ownPeople, votes: record.votes, votesNotCounted: record.votesOnClosed + record.votesOnLinked, votesOnClosed: record.votesOnClosed, votesOnLinked: record.votesOnLinked,
    closedRequests: record.closedRequests, linkedRequests: record.linkedRequests, updated: record.updated,
    requests, rows, undoable, undone,
  };
}

module.exports = { getEvidence };
