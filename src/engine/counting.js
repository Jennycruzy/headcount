'use strict';
// Counting rules (the unit is people). Pure functions: no Jira, no storage.
//
//  - A person counts once per idea, however many requests they made.
//  - A chain of closed requests is followed to its open idea; a loop ends the walk (each request counts once).
//  - Votes on requests are a separate number: a vote does not say who voted, so votes never add to people.

const { parseComment } = require('./graph');
const { compile } = require('./config');

const SOURCE_PROPERTY = 'headcount-source';
const IDEA_LABEL = 'headcount-idea';
const IDEA_TYPES = /^(idea|suggestion)$/i;
const LINK_TYPES = /^(duplicate|is evidence for|evidence)$/i;

/**
 * Reads what Headcount needs from one issue as the Jira search returns it.
 * `config` ({ ideaTypes, requestTypes, linkTypes }, see config.js) says which types are ideas and requests and which links count;
 * without it, Idea and Suggestion are ideas, every other issue is a request, and the Duplicate and evidence links count.
 */
function toIssue(raw, { config = null } = {}) {
  const rules = compile(config);
  const f = raw.fields || {};
  const source = raw.properties && raw.properties[SOURCE_PROPERTY];
  const labels = f.labels || [];
  // The note Headcount leaves when a person approves a match is not a request from that person.
  const authors = ((f.comment && f.comment.comments) || []).filter((c) => !parseComment(c.body)).map((c) => c.author).filter((a) => a && a.accountType !== 'app' && a.accountId).map((a) => a.accountId);
  const reporter = f.reporter && f.reporter.accountType !== 'app' ? f.reporter.accountId : null;
  const reporterId = source ? source.reporterHash || null : reporter;
  const commenters = source ? (source.commenterHashes || []).filter(Boolean) : authors.filter((a) => a !== reporter);
  const people = [reporterId, ...commenters].filter(Boolean);
  const links = (f.issuelinks || []).filter((l) => l && (l.outwardIssue || l.inwardIssue)).map((l) => ({
    id: l.id,
    type: l.type && l.type.name,
    // "relates to" reads the same from both ends: it has no direction that says which issue is the request.
    symmetric: !!(l.type && l.type.inward && l.type.inward === l.type.outward),
    direction: l.outwardIssue ? 'outward' : 'inward',
    key: (l.outwardIssue || l.inwardIssue).key,
  }));
  const typeName = f.issuetype && f.issuetype.name;
  const isIdea = labels.includes(IDEA_LABEL) || (rules ? rules.isIdeaType(typeName) : !!(typeName && IDEA_TYPES.test(typeName)));
  const done = !!(f.status && f.status.statusCategory && f.status.statusCategory.key === 'done');
  return {
    key: raw.key,
    summary: f.summary || '',
    type: typeName || null,
    isIdea,
    // A request is any issue that is not an idea, of a type the project counts as requests (sub-tasks never are).
    isRequest: !isIdea && !(f.issuetype && f.issuetype.subtask) && (rules ? rules.isRequestType(typeName) : true),
    linkType: rules ? rules.isLinkType : null,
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

const counts = (issue, l) => (issue.linkType ? issue.linkType(l.type) : LINK_TYPES.test(l.type || ''));

/**
 * The links that tie an issue up to what it asks for: outward links of a counted type ("duplicates", "is evidence for"), and
 * links such as "relates to" that read the same from both ends. Those can only lead to an idea, never along a chain.
 */
const parentLinks = (issue) => issue.links.filter((l) => counts(issue, l) && (l.symmetric || l.direction === 'outward')).map((l) => ({ key: l.key, symmetric: l.symmetric }));
const parentsOf = (issue) => parentLinks(issue).map((l) => l.key);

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
      for (const { key: p, symmetric } of parentLinks(issue)) {
        if (visited.has(p)) continue;
        const parent = issues.get(p);
        if (symmetric && !(parent && parent.isIdea && !parent.done && !parent.merged)) continue;
        visited.add(p);
        if (parent && parent.isIdea && !parent.done && !parent.merged) ideas.push(p);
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
  // An open idea that "duplicates" another open idea has been merged into it: its people count under the other one.
  for (const issue of issues.values()) {
    issue.merged = false;
    if (!issue.isIdea) continue;
    const target = issue.links.find((l) => l.direction === 'outward' && !l.symmetric && /duplicate/i.test(l.type || '') && issues.has(l.key) && issues.get(l.key).isIdea && !issues.get(l.key).done);
    if (!target) continue;
    // Two ideas that duplicate each other are not merged: nothing could be counted.
    const back = issues.get(target.key).links.some((l) => l.direction === 'outward' && l.key === issue.key && /duplicate/i.test(l.type || ''));
    issue.merged = !back;
  }
  const byIdea = new Map();
  for (const issue of issues.values()) {
    if (issue.isIdea && !issue.done && !issue.merged) {
      byIdea.set(issue.key, { idea: issue.key, own: new Set(issue.people), people: new Set(issue.people), votes: issue.votes, votesOnClosed: 0, votesOnLinked: 0, requests: [], closed: 0, linkedOpen: 0 });
    }
  }
  const deadEnds = [];
  let chainsWalked = 0;
  for (const issue of issues.values()) {
    if (!issue.isRequest && !issue.merged) continue;
    // A request counts when it links up to something. A closed request that says it was a duplicate but links nowhere is a dead end.
    const linked = parentsOf(issue).length > 0;
    if (!linked && !(issue.done && /duplicate/i.test(issue.resolution || ''))) continue;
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

/** Rank by people (or votes). Ties follow the key order of `tie`, so every list that uses the same keys gives the same places. */
function rank(records, unit = 'people', tie = (key) => key) {
  const value = (r) => (unit === 'votes' ? r.votes + r.votesOnClosed + r.votesOnLinked : r.people.length);
  return [...records].sort((a, b) => value(b) - value(a) || tie(a.idea).localeCompare(tie(b.idea))).map((r, i) => ({ idea: r.idea, rank: i + 1, value: value(r) }));
}

module.exports = { SOURCE_PROPERTY, IDEA_LABEL, toIssue, parentsOf, parentLinks, walkToIdeas, countIdeas, toRecord, toProperty, addRequest, rank };
