'use strict';
// Answers about demand read from Jira alone. The app's storage belongs to one installation, so when the agent is opened in
// Confluence it sees none of what the installation in Jira stored. The counts are on the Jira issues, and these reads start there.
const { createMemoryStore } = require('./store');
const { PROPERTY } = require('./field');
const { SOURCE_PROPERTY, toIssue, countIdeas, toRecord } = require('./counting');
const { FIELDS } = require('./recover');
const { chunks } = require('./pool');

const keyList = (keys) => keys.map((k) => `"${k}"`).join(', ');
const counted = (raw) => {
  const v = raw.properties && raw.properties[PROPERTY];
  return v && Number.isFinite(v.people) ? v : null;
};

/**
 * The counted ideas of a project as a store the read-only questions can use, or null when nothing is counted there.
 * The people behind a count are not on the issue, only how many there are, so a record holds a list of that length.
 */
async function storeFromJira({ jira, project }) {
  const { issues } = await jira.search({ jql: `project = "${project}" AND headcountPeople >= 0`, fields: ['summary'], properties: [PROPERTY, SOURCE_PROPERTY] });
  const ideas = issues.map((i) => ({ i, v: counted(i), source: i.properties && i.properties[SOURCE_PROPERTY] })).filter((x) => x.v);
  if (!ideas.length) return null;
  const store = createMemoryStore();
  const sample = ideas.some((x) => x.source && x.source.key);
  await store.set('settings', `project:${project}`, { mode: sample ? 'sample' : 'own', project });
  let finished = '';
  for (const { i, v, source } of ideas) {
    const from = v.sources || {};
    if (source && source.key) await store.set('sample_map', source.key, { project, jira: i.key, kind: 'idea', title: i.fields.summary, url: source.url, done: {} });
    await store.set('idea_count', i.key, {
      idea: i.key, people: Array.from({ length: v.people }, (_, n) => String(n)), ownPeople: from.idea || 0, votes: 0, votesOnClosed: v.votes_unresolved || 0, votesOnLinked: 0,
      closedRequests: from.closed_requests || 0, linkedRequests: from.linked_requests || 0, requests: [], updated: v.updated,
    });
    if (String(v.updated) > finished) finished = String(v.updated);
  }
  await store.set('recover_run', 'from-jira', { id: 'from-jira', projects: [project], finished });
  const titles = new Map(ideas.map(({ i }) => [i.key, i.fields.summary]));
  return { store, sample, titleOf: (key) => titles.get(key) || null };
}

/**
 * One idea's count, worked out again from its own links: the requests that lead to it, however many closed requests are between.
 * `store` holds the record when it agrees with the number on the idea. When it does not (the project counts other types or
 * links than the usual ones), only the number is given.
 */
async function ideaFromJira({ jira, ideaKey, now }) {
  const read = async (keys) => {
    const out = [];
    for (const part of chunks(keys, 50)) out.push(...(await jira.search({ jql: `key in (${keyList(part)})`, fields: FIELDS, properties: [SOURCE_PROPERTY, PROPERTY] })).issues);
    return out;
  };
  const [raw] = await read([ideaKey]);
  const value = raw && counted(raw);
  if (!value) return null;
  const issues = new Map([[raw.key, toIssue(raw)]]);
  let next = [raw.key];
  while (next.length) {
    const below = new Set(next.flatMap((k) => issues.get(k).links.filter((l) => l.direction === 'inward' && !l.symmetric).map((l) => l.key)).filter((k) => !issues.has(k)));
    next = [];
    for (const r of below.size ? await read([...below]) : []) {
      issues.set(r.key, toIssue(r));
      next.push(r.key);
    }
  }
  const c = countIdeas(issues).byIdea.get(raw.key);
  const record = c && toRecord(c, value.updated || now());
  if (!record || record.people.length !== value.people) return { value, title: raw.fields.summary, store: null };
  const store = createMemoryStore();
  await store.set('idea_count', raw.key, record);
  return { value, title: raw.fields.summary, store };
}

module.exports = { storeFromJira, ideaFromJira };
