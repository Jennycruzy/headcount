'use strict';
// Loads the sample backlog into the project the page is open in: public ideas, their closed requests (with the real
// chains) and incoming open requests, all from the bundled snapshot. Runs in queue jobs, safe to run again.
const { pool, chunks } = require('./pool');
const { SOURCE_PROPERTY, IDEA_LABEL } = require('./counting');
const { writeLink } = require('./links');

const SAMPLE_LABEL = 'sample';
const CHUNK = 50;
const IDEA_CHUNK = 25; // ideas go in smaller chunks so more of them run at once and their requests can start sooner
const PHASES = ['ideas', 'requests-1', 'requests-2', 'requests-3', 'ended', 'incoming'];
const ITEM_PARALLEL = 12;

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
  // Each request chunk should wait for as few parent chunks as possible: order requests by where their parents sit.
  const position = new Map();
  const place = (phase) => phases[phase].forEach((item, n) => position.set(item.source, n));
  place('ideas');
  for (const phase of ['requests-1', 'requests-2', 'requests-3']) {
    const at = (item) => Math.min(...item.parents.map((p) => (position.has(p) ? position.get(p) : Infinity)));
    phases[phase].sort((a, b) => at(a) - at(b) || a.source.localeCompare(b.source));
    place(phase);
  }
  const ended = snapshot.closedWithoutOpenIdea || [];
  const endedKeys = new Set(ended.map((r) => r.key));
  // The loose ends are created from the end of the chain backwards, so each link points at an issue that exists.
  for (const r of ended) {
    const parents = (r.links || []).filter((l) => l.type === 'Duplicate' && l.direction === 'outward' && endedKeys.has(l.key)).map((l) => l.key);
    phases.ended.push(row(r, { kind: 'request', closed: true, parents }));
  }
  // The morning queue's work: real closed requests held back from their idea (created open, unlinked), and real recent suggestions.
  for (const r of snapshot.heldBack || []) phases.incoming.push(row(r, { kind: 'held', closed: false, parents: [], heldFor: r.answer }));
  for (const r of snapshot.incoming || []) phases.incoming.push(row(r, { kind: 'incoming', closed: false, parents: [] }));
  return phases;
}

const chunkSize = (phase) => (phase === 'ideas' ? IDEA_CHUNK : CHUNK);
const phaseChunks = (plan, phase) => chunks(plan[phase], chunkSize(phase));
const totalItems = (plan) => PHASES.reduce((a, p) => a + plan[p].length, 0);
const chunkId = (phase, index, stage = 'create') => `${phase}:${index}:${stage}`;

/**
 * The load runs in two steps per chunk. Step one creates the issues, writes their source property and closes the
 * closed ones; it needs nothing else, so every chunk of every phase starts at once. Step two links requests to their
 * parents; a chunk's links start as soon as the chunks that hold its parents (and itself) are created.
 * @returns {{ nodes: {id: string, phase: string, index: number, stage: string}[], deps: Map<string, Set<string>>, dependents: Map<string, string[]> }}
 */
function chunkGraph(plan) {
  const list = [];
  const where = new Map(); // source key -> create node id
  PHASES.forEach((phase) => phaseChunks(plan, phase).forEach((items, index) => {
    const id = chunkId(phase, index);
    list.push({ id, phase, index, stage: 'create', items });
    for (const item of items) where.set(item.source, id);
  }));
  const deps = new Map(list.map((c) => [c.id, new Set()]));
  const nodes = list.map(({ id, phase, index, stage }) => ({ id, phase, index, stage }));
  for (const c of list) {
    if (!c.items.some((i) => i.parents.length)) continue;
    const id = chunkId(c.phase, c.index, 'link');
    const need = new Set([c.id]);
    for (const item of c.items) for (const parent of item.parents) if (where.has(parent)) need.add(where.get(parent));
    nodes.push({ id, phase: c.phase, index: c.index, stage: 'link' });
    deps.set(id, need);
  }
  const dependents = new Map(nodes.map((n) => [n.id, []]));
  for (const [id, need] of deps) for (const d of need) dependents.get(d).push(id);
  return { nodes, deps, dependents };
}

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

/** Finds sample issues already on the site, by their headcount-source property. Returns Map source key -> entry. */
async function findExisting({ jira, store, project }) {
  const map = new Map();
  for (const { id, value } of await store.list('sample_map')) if (value.project === project) map.set(id, value);
  try {
    const { issues } = await jira.search({ jql: `project = "${project}" AND labels = "${SAMPLE_LABEL}"`, fields: ['labels'], properties: [SOURCE_PROPERTY] });
    for (const i of issues) {
      const p = i.properties && i.properties[SOURCE_PROPERTY];
      if (p && p.key && !map.has(p.key)) map.set(p.key, { project, jira: i.key, done: {}, found: true });
    }
  } catch (e) { /* the search index can lag; the stored map is enough */ }
  return map;
}

/**
 * Remembers the sample issues that already exist on the site (a reinstall clears the app's storage but not the issues),
 * so a second load never creates them again. One search; it finds nothing on a project without sample issues.
 */
async function reconcile({ jira, store, project }) {
  const stored = (await store.list('sample_map')).filter((e) => e.value.project === project);
  if (stored.length) return stored.length;
  const found = await findExisting({ jira, store, project });
  let n = 0;
  for (const [source, entry] of found) { await store.set('sample_map', source, entry); n += 1; }
  return n;
}

/**
 * Processes one step of one chunk. Every action is skipped when its result already exists, so a retry never
 * creates a second copy. `recovering` is true when an earlier attempt of this step started: then the site is
 * searched for what that attempt wrote and each link is checked before it is written.
 * stage 'create': make the issues, write their source property, close the closed ones.
 * stage 'link': link each request to its idea (or to the request it was closed into).
 */
async function loadChunk({ jira, store, project, types, plan, phase, index, stage = 'create', approval, now, recovering = false, orientation = { known: false, flipped: false }, cache = {} }) {
  const items = phaseChunks(plan, phase)[index] || [];
  const existing = recovering ? await findExisting({ jira, store, project }) : new Map();
  // Only the entries this chunk needs: its own items and (for links) their parents.
  const need = new Set(items.flatMap((i) => [i.source, ...(stage === 'link' ? i.parents : [])]));
  await pool([...need].filter((k) => !existing.has(k)), 16, async (k) => { const v = await store.get('sample_map', k); if (v && v.project === project) existing.set(k, v); });
  const entry = (item) => existing.get(item.source);
  // Issues found on the site (not made by this app run) may already have some of their links: check before writing.
  if (items.some((i) => entry(i) && entry(i).found && !entry(i).done[`step:${stage}`])) recovering = true;
  const stats = { created: 0, closed: 0, linked: 0, skipped: 0, errors: [] };
  const fail = (item, error) => stats.errors.push({ source: item.source, message: String(error.message || error).slice(0, 200), retry: !!error.retryable });

  if (stage === 'create') {
    const fresh = items.filter((i) => !entry(i));
    stats.created = fresh.length; stats.skipped = items.length - fresh.length;
    const issueType = (kind) => (kind === 'idea' ? types.idea : types.request);
    for (const kind of ['idea', 'request', 'incoming', 'held']) {
      const group = fresh.filter((i) => i.kind === kind);
      if (!group.length) continue;
      const keys = await jira.bulkCreate(project, issueType(kind), group.map((i) => ({ summary: summaryOf(i), description: descriptionOf(i), labels: labelsOf(i) })));
      await pool(group.map((g, n) => [g, keys[n]]), 16, async ([item, key]) => {
        const value = { project, jira: key, done: {}, kind: item.kind, url: item.url, title: item.title, ...(item.heldFor ? { heldFor: item.heldFor } : {}) };
        existing.set(item.source, value);
        await store.set('sample_map', item.source, value);
      });
    }
  }

  const process = async (item) => {
    const e = entry(item);
    try {
      if (stage === 'create') {
        if (!e.done.property) { await jira.setProperty(e.jira, SOURCE_PROPERTY, propertyOf(item)); e.done.property = true; }
        if (item.closed && !e.done.closed) {
          await jira.moveToDone(e.jira, { resolution: item.resolution === 'Duplicate' || !item.resolution ? 'Duplicate' : item.resolution, cache });
          e.done.closed = true; stats.closed += 1;
        }
      } else {
        for (const parent of item.parents) {
          const p = existing.get(parent);
          if (!p) throw new Error(`Parent ${parent} is not on the site yet`);
          if (e.done[`link:${parent}`]) continue;
          await writeLink({ jira, requestKey: e.jira, ideaKey: p.jira, approval, orientation, recheck: recovering });
          e.done[`link:${parent}`] = true; stats.linked += 1;
        }
      }
    } catch (error) { fail(item, error); }
    if (!stats.errors.some((x) => x.source === item.source)) e.done[`step:${stage}`] = true;
    await store.set('sample_map', item.source, e);
  };
  const todo = stage === 'link' ? items.filter((i) => i.parents.length) : items;
  // The first item learns which transition closes an issue and which way this site reads a link; the rest reuse it.
  const [head, ...rest] = todo;
  if (head) await process(head);
  await pool(rest, ITEM_PARALLEL, process);
  return stats;
}

module.exports = { SAMPLE_LABEL, PHASES, CHUNK, IDEA_CHUNK, reconcile, planSample, phaseChunks, chunkGraph, chunkId, totalItems, chooseTypes, findExisting, loadChunk, propertyOf };
