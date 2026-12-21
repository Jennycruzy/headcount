'use strict';
// What Jira shows in the "People asking" field and in JQL, read from the same property Recover writes.
const { pool } = require('./pool');

const PROPERTY = 'headcount';

/** The JQL a person can paste to sort any backlog by people asking. The alias is declared in the manifest. */
const DEMAND_JQL = 'headcountPeople > 10 ORDER BY headcountPeople DESC';
const JQL_ALIAS = 'headcountPeople';

/**
 * The value function of the field: Jira passes `{ field, issues: [{ id }] }` and wants one value per issue, in order.
 * An issue Headcount has not counted gets null, which Jira shows as empty. Never throws: one bad read is one empty value.
 * @param {{ issues?: {id: string}[] }} arg
 * @param {(issueId: string, name: string) => Promise<any>} getProperty
 */
async function peopleAskingValues(arg, getProperty) {
  const issues = (arg && Array.isArray(arg.issues)) ? arg.issues : [];
  return pool(issues, 8, async (issue) => {
    try {
      const value = await getProperty(String(issue.id), PROPERTY);
      const n = value && Number(value.people);
      return Number.isFinite(n) && n >= 0 ? n : null;
    } catch (e) { return null; }
  });
}

/** The number beside "Headcount" on an idea's page, seen before anyone opens the section. Empty when the idea has no count or it cannot be read. */
async function peopleStatus(payload, getProperty) {
  const issue = payload && payload.extension && payload.extension.issue;
  if (!issue || !issue.id) return {};
  const [n] = await peopleAskingValues({ issues: [{ id: issue.id }] }, getProperty);
  return n === null ? {} : { status: { type: 'lozenge', value: { label: `${n.toLocaleString('en-US')} ${n === 1 ? 'person' : 'people'}`, type: 'inprogress' } } };
}

/** The field type Jira gives this app's field: it names the app and the environment, so another install's field never matches. */
const askingFieldType = ({ appAri, environmentAri }) => `ari:cloud:ecosystem::extension/${appAri.appId}/${environmentAri.environmentId}/static/people-asking`;

const COUNTED = `${JQL_ALIAS} >= 0`;
const BY_PEOPLE = `ORDER BY ${JQL_ALIAS} DESC`;
const quoted = (keys) => keys.map((k) => `"${k}"`).join(', ');

/** The projects whose ideas carry a count, busiest first. Asks for one issue at a time, leaving out the projects already seen. */
async function countedProjects(jira, max = 6) {
  const found = [];
  while (found.length < max) {
    const others = found.length ? ` AND project not in (${quoted(found)})` : '';
    const { issues } = await jira.search({ jql: `${COUNTED}${others} ${BY_PEOPLE}`, fields: ['summary'], limit: 1, pageSize: 1 });
    if (!issues.length) break;
    found.push(issues[0].key.replace(/-\d+$/, ''));
  }
  return found;
}

/**
 * The top ideas by people for a project, for the Confluence macro. Read from the counts on the Jira issues: the app's
 * own storage belongs to one installation, so the copy of the app in Confluence cannot see what the one in Jira stored.
 */
async function topIdeas({ jira, project, limit = 10 }) {
  const asked = Math.floor(Number(limit));
  const n = asked >= 1 ? Math.min(25, asked) : 10;
  const where = `project = "${project}" AND ${COUNTED}`;
  const { issues, truncated } = await jira.search({ jql: `${where} ${BY_PEOPLE}`, fields: ['summary'], properties: [PROPERTY], limit: 100 });
  const rows = issues
    .map((i) => ({ i, v: i.properties && i.properties[PROPERTY] }))
    .filter(({ v }) => v && Number.isFinite(v.people))
    .map(({ i, v }) => ({ key: i.key, title: i.fields.summary, people: v.people, requests: ((v.sources && v.sources.closed_requests) || 0) + ((v.sources && v.sources.linked_requests) || 0) }))
    .sort((a, b) => b.people - a.people || b.requests - a.requests || a.key.localeCompare(b.key, 'en', { numeric: true }));
  const total = truncated ? Math.max(rows.length, await jira.count(where)) : rows.length;
  return { total, rows: rows.slice(0, n) };
}

module.exports = { PROPERTY, DEMAND_JQL, JQL_ALIAS, peopleAskingValues, askingFieldType, peopleStatus, countedProjects, topIdeas };
