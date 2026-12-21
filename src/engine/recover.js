'use strict';
// Recover: walks every closed request and every chain to its open idea, adds the people, and writes the counts.
const { pool } = require('./pool');
const { HeadcountError } = require('./codes');
const { SOURCE_PROPERTY, toIssue, countIdeas, toRecord, toProperty, rank } = require('./counting');

const FIELDS = ['summary', 'status', 'resolution', 'labels', 'issuelinks', 'issuetype', 'reporter', 'votes', 'comment', 'created'];

/** Reads every issue of the projects the way counting needs them. */
async function readIssues({ jira, projects, config = null, extraField = null }) {
  const jql = `project in (${projects.map((p) => `"${p}"`).join(',')})`;
  const { issues, truncated } = await jira.search({ jql, fields: extraField ? [...FIELDS, extraField] : FIELDS, properties: [SOURCE_PROPERTY] });
  const map = new Map();
  const shown = new Map(); // key -> the issue's id and the number its field shows today
  for (const raw of issues) {
    map.set(raw.key, toIssue(raw, { config }));
    if (extraField) shown.set(raw.key, { id: raw.id, people: raw.fields[extraField] ?? null });
  }
  return { issues: map, truncated, shown };
}

/** Counts every open idea. Pure over the issues. */
function countProject(issues, now) {
  const { byIdea, deadEnds, chainsWalked } = countIdeas(issues);
  const records = [...byIdea.values()].map((c) => toRecord(c, now));
  return { records, deadEnds, chainsWalked };
}

/** What changed for the ranking: each idea's rank by people before (the idea's own people) and after. */
function rankMoves(records, tie) {
  const before = rank(records.map((r) => ({ ...r, people: new Array(r.ownPeople) })), 'people', tie);
  const after = rank(records, 'people', tie);
  const was = new Map(before.map((b) => [b.idea, b.rank]));
  const own = new Map(records.map((r) => [r.idea, r.ownPeople]));
  // `peopleNow` is the idea's whole count after this Recover; `added` is how many of them this Recover found.
  return after.map((a) => ({ idea: a.idea, from: was.get(a.idea), to: a.rank, peopleNow: a.value, added: a.value - own.get(a.idea), change: was.get(a.idea) - a.rank }));
}

/** Writes the "People asking" field of the ideas whose number changed. Returns how many it wrote, or null when it could not. */
async function writeAsking({ jira, fieldId, records, shown }) {
  if (!fieldId) return null;
  const values = records.map((r) => ({ ...shown.get(r.idea), now: r.people.length })).filter((v) => v.id && v.people !== v.now).map((v) => ({ id: v.id, people: v.now }));
  try { await jira.setAsking(fieldId, values); return values.length; } catch (e) {
    console.warn(`People asking field not written: ${e.message}`);
    return null;
  }
}

/**
 * Recover for the chosen projects. Writes idea_count (storage) and the `headcount` property on each idea
 * (read back; a failed write keeps the count in storage and reports H003 for that idea).
 */
async function recover({ jira, store, projects, config = null, now = () => new Date().toISOString(), onProgress = async () => {}, runId, writeProperties = true, afterCount = null }) {
  const started = now();
  const fieldId = await jira.askingField().catch(() => null);
  const { issues, truncated, shown } = await readIssues({ jira, projects, config, extraField: fieldId });
  const { records, deadEnds, chainsWalked } = countProject(issues, started);
  if (!records.length) throw new HeadcountError('H004', projects.join(','));
  // The caller may publish what was counted (the Teamwork Graph) while the issues are still in hand.
  if (afterCount) await afterCount({ records, issues });
  const previous = new Map((await store.list('idea_count')).map((r) => [r.id, r.value]));
  let requestsAdded = 0;
  let peopleAdded = 0;
  for (const r of records) {
    const was = previous.get(r.idea);
    requestsAdded += r.closedRequests + r.linkedRequests - (was ? was.closedRequests + was.linkedRequests : 0);
    peopleAdded += r.people.length - r.ownPeople;
  }
  let written = 0;
  const propertyFailures = [];
  await pool(records, 8, async (r) => {
    await store.set('idea_count', r.idea, r);
    if (writeProperties) {
      const value = toProperty(r);
      try {
        await jira.setProperty(r.idea, 'headcount', value);
        const back = await jira.getProperty(r.idea, 'headcount');
        if (!back || back.people !== value.people) throw new Error('read back differs');
      } catch (e) { propertyFailures.push(r.idea); }
    }
    written += 1;
    if (written % 25 === 0 || written === records.length) await onProgress({ written, total: records.length });
  });
  const fieldsWritten = writeProperties ? await writeAsking({ jira, fieldId, records, shown }) : null;
  const run = {
    id: runId || started,
    projects,
    started,
    finished: now(),
    ideas: records.length,
    chainsWalked,
    requestsAdded,
    peopleAdded,
    deadEnds,
    votesOnClosed: records.reduce((a, r) => a + r.votesOnClosed, 0),
    truncated,
    propertyFailures,
    fieldsWritten,
    moves: rankMoves(records, (key) => { const i = issues.get(key); return (i && i.source && i.source.key) || key; }).filter((m) => m.change !== 0).sort((a, b) => b.change - a.change).slice(0, 50),
  };
  await store.set('recover_run', run.id, run);
  await store.set('settings', `last_recover:${projects.join(':')}`, run.id);
  return run;
}

module.exports = { recover, readIssues, countProject, rankMoves, FIELDS };
