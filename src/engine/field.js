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

/** The top ideas by people for a project, for the Confluence macro. Pure over the stored counts. */
function rankTop({ records, titleOf, project, limit = 10 }) {
  const asked = Math.floor(Number(limit));
  const n = asked >= 1 ? Math.min(25, asked) : 10;
  const rows = records
    .filter((r) => r && Array.isArray(r.people) && String(r.idea).startsWith(`${project}-`))
    .map((r) => ({ key: r.idea, title: titleOf(r.idea), people: r.people.length, requests: (r.closedRequests || 0) + (r.linkedRequests || 0) }))
    .sort((a, b) => b.people - a.people || b.requests - a.requests || a.key.localeCompare(b.key, 'en', { numeric: true }));
  return { total: rows.length, rows: rows.slice(0, n) };
}

module.exports = { PROPERTY, DEMAND_JQL, JQL_ALIAS, peopleAskingValues, askingFieldType, peopleStatus, rankTop };
