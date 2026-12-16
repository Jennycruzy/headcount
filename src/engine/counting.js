'use strict';
// Counting rules (the unit is people). Pure functions: no Jira, no storage.
//
//  - A person counts once per idea, however many requests they made.
//  - A chain of closed requests is followed to its open idea; a loop ends the walk (each request counts once).
//  - Votes on requests are a separate number: a vote does not say who voted, so votes never add to people.

const { parseComment } = require('./graph');

const SOURCE_PROPERTY = 'headcount-source';
const IDEA_LABEL = 'headcount-idea';
const IDEA_TYPES = /^(idea|suggestion)$/i;
const LINK_TYPES = /^(duplicate|is evidence for|evidence)$/i;

/** Reads what Headcount needs from one issue as the Jira search returns it. */
function toIssue(raw, { ideaTypes = IDEA_TYPES } = {}) {
  const f = raw.fields || {};
  const source = raw.properties && raw.properties[SOURCE_PROPERTY];
  const labels = f.labels || [];
  // The note Headcount leaves when a person approves a match is not a request from that person.
  const authors = ((f.comment && f.comment.comments) || []).filter((c) => !parseComment(c.body)).map((c) => c.author).filter((a) => a && a.accountType !== 'app' && a.accountId).map((a) => a.accountId);
  const reporter = f.reporter && f.reporter.accountType !== 'app' ? f.reporter.accountId : null;
  const reporterId = source ? source.reporterHash || null : reporter;
  const commenters = source ? (source.commenterHashes || []).filter(Boolean) : authors.filter((a) => a !== reporter);
  const people = [reporterId, ...commenters].filter(Boolean);
  const links = (f.issuelinks || []).map((l) => ({
    id: l.id,
    type: l.type && l.type.name,
    direction: l.outwardIssue ? 'outward' : 'inward',
    key: (l.outwardIssue || l.inwardIssue).key,
  }));
  const done = !!(f.status && f.status.statusCategory && f.status.statusCategory.key === 'done');
  return {
    key: raw.key,
    summary: f.summary || '',
    isIdea: labels.includes(IDEA_LABEL) || !!(f.issuetype && ideaTypes.test(f.issuetype.name)),
    done,
    resolution: (f.resolution && f.resolution.name) || null,
    labels,
    votes: source ? source.votes || 0 : (f.votes && f.votes.votes) || 0,
    people: [...new Set(people)],
    reporter: reporterId,
    commenters: [...new Set(commenters)],
    links,
    source: source || null,
    created: source ? source.created : f.created,
    url: source ? source.url : null,
  };
}

/** The issues a request says it duplicates (or is evidence for): outward links of the right type. */
const parentsOf = (issue) => issue.links.filter((l) => LINK_TYPES.test(l.type || '') && l.direction === 'outward').map((l) => l.key);

/**
 * Follows the links from one request up to the ideas it leads to. Each issue is visited once, so a loop ends the walk.
 * @returns {{ ideas: string[], visited: string[], deadEnd: boolean, depth: number }}
 */
function walkToIdeas(startKey, issues) {
  const visited = new Set([startKey]);
  const ideas = [];
  let frontier = [startKey];
  let depth = 0;
  while (frontier.length) {
    const next = [];
    for (const k of frontier) {
      const issue = issues.get(k);
      if (!issue) continue;
      for (const p of parentsOf(issue)) {
        if (visited.has(p)) continue;
        visited.add(p);
        const parent = issues.get(p);
        if (parent && parent.isIdea && !parent.done) ideas.push(p);
        else if (parent) next.push(p);
      }
    }
    if (next.length) depth += 1;
    frontier = next;
  }
  return { ideas, visited: [...visited], deadEnd: ideas.length === 0, depth };
}

/**
 * Counts every open idea from the issues Jira holds.
 * @param {Map<string, ReturnType<typeof toIssue>>} issues
 * @returns {{ byIdea: Map<string, object>, deadEnds: string[], chainsWalked: number }}
 */
function countIdeas(issues) {
  const byIdea = new Map();
  for (const issue of issues.values()) {
    if (issue.isIdea && !issue.done) {
      byIdea.set(issue.key, { idea: issue.key, own: new Set(issue.people), people: new Set(issue.people), votes: issue.votes, votesOnClosed: 0, votesOnLinked: 0, requests: [], closed: 0, linkedOpen: 0 });
    }
  }
  const deadEnds = [];
  let chainsWalked = 0;
  for (const issue of issues.values()) {
    if (issue.isIdea) continue;
    // A request counts when it links up to something, or when it was closed as a duplicate of something.
    if (!parentsOf(issue).length && !(issue.done && issue.resolution === 'Duplicate')) continue;
    const walk = walkToIdeas(issue.key, issues);
    chainsWalked += 1;
    if (walk.deadEnd) { if (issue.done) deadEnds.push(issue.key); continue; }
    for (const ideaKey of walk.ideas) {
      const c = byIdea.get(ideaKey);
      if (!c) continue;
      issue.people.forEach((p) => c.people.add(p));
      if (issue.done) { c.votesOnClosed += issue.votes; c.closed += 1; } else { c.votesOnLinked += issue.votes; c.linkedOpen += 1; }
      c.requests.push(issue.key);
    }
  }
  return { byIdea, deadEnds, chainsWalked };
}

/** The record stored for one idea (people as a sorted list so equal counts are equal records). */
function toRecord(c, now) {
  return {
    idea: c.idea,
    people: [...c.people].sort(),
    ownPeople: c.own.size,
    votes: c.votes,
    votesOnClosed: c.votesOnClosed,
    votesOnLinked: c.votesOnLinked,
    closedRequests: c.closed,
    linkedRequests: c.linkedOpen,
    requests: [...c.requests].sort(),
    updated: now,
  };
}

/** The small summary written onto the idea as an entity property. */
const toProperty = (record) => ({
  people: record.people.length,
  votes_unresolved: record.votesOnClosed + record.votesOnLinked,
  sources: { idea: record.ownPeople, closed_requests: record.closedRequests, linked_requests: record.linkedRequests },
  updated: record.updated,
});

/** Adds one approved request to an idea's record. Returns a new record; the old one is untouched. */
function addRequest(record, request, now) {
  if (record.requests.includes(request.key)) return record;
  const people = new Set(record.people);
  request.people.forEach((p) => people.add(p));
  return {
    ...record,
    people: [...people].sort(),
    votesOnLinked: record.votesOnLinked + (request.done ? 0 : request.votes),
    votesOnClosed: record.votesOnClosed + (request.done ? request.votes : 0),
    linkedRequests: record.linkedRequests + (request.done ? 0 : 1),
    closedRequests: record.closedRequests + (request.done ? 1 : 0),
    requests: [...record.requests, request.key].sort(),
    updated: now,
  };
}

/** Rank by people (or votes). Ties keep the idea key order so the list is stable. */
function rank(records, unit = 'people') {
  const value = (r) => (unit === 'votes' ? r.votes + r.votesOnClosed + r.votesOnLinked : r.people.length);
  return [...records].sort((a, b) => value(b) - value(a) || a.idea.localeCompare(b.idea)).map((r, i) => ({ idea: r.idea, rank: i + 1, value: value(r) }));
}

module.exports = { SOURCE_PROPERTY, IDEA_LABEL, toIssue, parentsOf, walkToIdeas, countIdeas, toRecord, toProperty, addRequest, rank };
