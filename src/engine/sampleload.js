'use strict';
// Loads the sample backlog into the project the page is open in: public ideas, their closed requests (with the real
// chains) and incoming open requests, all from the bundled snapshot. Runs in queue jobs, safe to run again.
const { pool, chunks } = require('./pool');
const { SOURCE_PROPERTY, IDEA_LABEL } = require('./counting');
const { writeLink } = require('./links');

const SAMPLE_LABEL = 'sample';
const CHUNK = 50;
const PHASES = ['ideas', 'requests-1', 'requests-2', 'requests-3', 'ended', 'incoming'];

/** What gets created, in phases. Pure: depends only on the snapshot. */
function planSample(snapshot) {
  const phases = Object.fromEntries(PHASES.map((p) => [p, []]));
  const row = (r, extra) => ({ ...extra, source: r.key, title: r.title, url: r.url, created: r.created, votes: r.votes, reporter: r.reporter, commenters: r.commenters || [], resolution: r.resolution || null });
  const requests = new Map(); // a closed request can sit under more than one idea: one issue, one link per idea
  for (const idea of snapshot.ideas) {
    phases.ideas.push(row(idea, { kind: 'idea', closed: false, parents: [] }));
    for (const r of idea.requests) {
      const depth = Math.min(r.depth || 1, 3);
      const seen = requests.get(r.key);
      if (seen) { seen.parents.push(r.parent); seen.depth = Math.max(seen.depth, depth); } else requests.set(r.key, { ...row(r, { kind: 'request', closed: true, parents: [r.parent] }), depth });
    }
  }
  for (const r of requests.values()) phases[`requests-${r.depth}`].push(r);
  const ended = snapshot.closedWithoutOpenIdea || [];
  const endedKeys = new Set(ended.map((r) => r.key));
  // The loose ends are created from the end of the chain backwards, so each link points at an issue that exists.
  for (const r of ended) {
    const parents = (r.links || []).filter((l) => l.type === 'Duplicate' && l.direction === 'outward' && endedKeys.has(l.key)).map((l) => l.key);
    phases.ended.push(row(r, { kind: 'request', closed: true, parents }));
  }
  for (const r of snapshot.incoming || []) phases.incoming.push(row(r, { kind: 'incoming', closed: false, parents: [] }));
  return phases;
}

const phaseChunks = (plan, phase) => chunks(plan[phase], CHUNK);
const totalItems = (plan) => PHASES.reduce((a, p) => a + plan[p].length, 0);

const summaryOf = (item) => item.title.slice(0, 250);
const descriptionOf = (item) => `Public request ${item.source}: ${item.url}`;
const labelsOf = (item) => (item.kind === 'idea' ? [IDEA_LABEL, SAMPLE_LABEL] : [SAMPLE_LABEL]);
const propertyOf = (item) => ({ key: item.source, url: item.url, created: item.created, votes: item.votes, reporterHash: item.reporter, commenterHashes: item.commenters });

/**
 * Picks the issue type for ideas: "Idea" or "Suggestion" when the project has it, else "Task".
 * Requests are always "Task" (or the first standard type when there is none).
 */
function chooseTypes(project) {
  const names = (project.issueTypes || []).filter((t) => !t.subtask).map((t) => t.name);
  const find = (...wanted) => names.find((n) => wanted.includes(n.toLowerCase()));
  const idea = find('idea', 'suggestion') || find('task') || names[0];
  const request = find('task') || names[0];
  return { idea, request };
}

/** Finds sample issues already on the site, by their headcount-source property. Returns Map source key -> Jira key. */
async function findExisting({ jira, store, project }) {
  const map = new Map();
  for (const { id, value } of await store.list('sample_map')) if (value.project === project) map.set(id, value);
  try {
    const { issues } = await jira.search({ jql: `project = "${project}" AND labels = "${SAMPLE_LABEL}"`, fields: ['labels'], properties: [SOURCE_PROPERTY] });
    for (const i of issues) {
      const p = i.properties && i.properties[SOURCE_PROPERTY];
      if (p && p.key && !map.has(p.key)) map.set(p.key, { project, jira: i.key, done: {} });
    }
  } catch (e) { /* the search index can lag; the stored map is enough */ }
  return map;
}

/**
 * Processes one chunk of one phase. Every step is skipped when its result already exists, so a retry never
 * creates a second copy.
 */
async function loadChunk({ jira, store, project, types, plan, phase, index, approval, now }) {
  const items = phaseChunks(plan, phase)[index] || [];
  const existing = await findExisting({ jira, store, project });
  const entry = (item) => existing.get(item.source);
  const fresh = items.filter((i) => !entry(i));
  const issueType = (kind) => (kind === 'idea' ? types.idea : types.request);
  for (const kind of ['idea', 'request', 'incoming']) {
    const group = fresh.filter((i) => i.kind === kind);
    if (!group.length) continue;
    const keys = await jira.bulkCreate(project, issueType(kind), group.map((i) => ({ summary: summaryOf(i), description: descriptionOf(i), labels: labelsOf(i) })));
    for (let n = 0; n < group.length; n++) {
      const value = { project, jira: keys[n], done: {}, kind: group[n].kind, url: group[n].url, title: group[n].title };
      existing.set(group[n].source, value);
      await store.set('sample_map', group[n].source, value);
    }
  }
  const stats = { created: fresh.length, closed: 0, linked: 0, skipped: items.length - fresh.length, errors: [] };
  const step = async (item, name, fn) => {
    const e = entry(item);
    if (e.done[name]) return;
    await fn(e);
    e.done[name] = true;
    await store.set('sample_map', item.source, e);
  };
  await pool(items, 8, async (item) => {
    try {
      await step(item, 'property', (e) => jira.setProperty(e.jira, SOURCE_PROPERTY, propertyOf(item)));
      if (item.closed) {
        await step(item, 'closed', async (e) => { await jira.moveToDone(e.jira, { resolution: item.resolution === 'Duplicate' || !item.resolution ? 'Duplicate' : item.resolution }); stats.closed += 1; });
      }
      for (const parent of item.parents) {
        const p = existing.get(parent);
        if (!p) throw new Error(`Parent ${parent} is not on the site yet`);
        await step(item, `link:${parent}`, async (e) => { await writeLink({ jira, requestKey: e.jira, ideaKey: p.jira, approval }); stats.linked += 1; });
      }
    } catch (error) {
      stats.errors.push({ source: item.source, message: String(error.message || error).slice(0, 200), retry: !!error.retryable });
    }
  });
  return stats;
}

module.exports = { SAMPLE_LABEL, PHASES, CHUNK, planSample, phaseChunks, totalItems, chooseTypes, findExisting, loadChunk, propertyOf };
