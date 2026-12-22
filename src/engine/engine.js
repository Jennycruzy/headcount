'use strict';
// The engine: everything a resolver or a queue job does, with its dependencies passed in so it runs the same
// in Forge and in tests.
//   deps: { jira, jobJira, userJira, store, queue, embedder, snapshot, vectors, now, newId }
//   `jira` serves resolvers (25 s: short waits on 429); `jobJira` serves queue jobs (300 s: longer waits, with a deadline).
const { HeadcountError, toFailure } = require('./codes');
const { chunks } = require('./pool');
const { planSample, phaseChunks, chunkGraph, chunkId, reconcile, totalItems, chooseTypes, loadChunk, PHASES, SAMPLE_LABEL } = require('./sampleload');
const { recover } = require('./recover');
const { getIndex, indexIdeas } = require('./matching');
const { buildQueue, listQueue, queueSummary, approve, undo, reject, newIdea, findCandidates } = require('./morning');
const { prepareSample } = require('../sample');
const { selfTest } = require('./selftest');
const { getEvidence } = require('./evidence');
const { draftIdeaTitle } = require('./text');
const { layoutClusters } = require('./layout');
const { unpackVector } = require('../matcher/vectors');
const { commentText } = require('./graph');
const { preview: previewMerge, merge: runMerge, undoMerge } = require('./merge');
const { writeWeekly, NO_SPACE } = require('./weekly');
const { chooseDefaults, normalize: normalizeConfig, quoteJql, smallProject, MIN_IDEAS, MIN_LINKS } = require('./config');
const { howCounted, votesNote, whichIdea: findIdea, repeatIdeas: findRepeats, demandShift: shiftOf, splitRequest } = require('./demand');
const { matchRequest, requestEmbeddingText } = require('../matcher/matcher');
const { packVector } = require('../matcher/vectors');

const { DEMAND_JQL, countedProjects, topIdeas } = require('./field');
const { storeFromJira, ideaFromJira } = require('./fromjira');

const REQUEST_LABEL = 'headcount-request';

function createEngine(deps) {
  const { jira, store, queue } = deps;
  // The bundled public data, split into the team's backlog and the requests held back for the morning queue.
  const prepared = prepareSample(deps.snapshot, deps.vectors, deps.split);
  const { snapshot, vectors } = prepared;
  const MIN_IDEAS_RUN = deps.minIdeas === undefined ? MIN_IDEAS : deps.minIdeas;
  const MIN_LINKS_RUN = deps.minLinks === undefined ? MIN_LINKS : deps.minLinks;
  const now = deps.now || (() => new Date().toISOString());
  const newId = deps.newId || (() => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`);
  let planCache = null;
  const plan = () => (planCache = planCache || planSample(snapshot));
  const project = (ctx) => {
    const key = ctx && ctx.extension && ctx.extension.project && ctx.extension.project.key;
    if (!key) throw new Error('This page needs a project.');
    return key;
  };
  const accountId = (ctx) => (ctx && ctx.accountId) || 'unknown';
  const guard = async (fn) => { try { return await fn(); } catch (e) { return toFailure(e); } };

  const MAX_CHUNK_ATTEMPTS = 6;
  const RETRY_DELAY_SECONDS = 20;
  const JOB_SECONDS = 270; // queue jobs may run 300 s; stop waiting on Jira well before that

  // ---- jobs ----
  async function startJob(kind, extra) {
    const id = `${kind}-${newId()}`;
    const job = { id, kind, state: 'queued', progress: null, result: null, error: null, createdAt: now(), ...extra };
    await store.set('job', id, job);
    await queue.push({ body: { kind, jobId: id, ...extra } });
    return job;
  }
  async function updateJob(id, patch) {
    const job = (await store.get('job', id)) || { id };
    const next = { ...job, ...patch };
    await store.set('job', id, next);
    return next;
  }
  async function runJob(payload, fn) {
    const { jobId } = payload;
    await updateJob(jobId, { state: 'running', startedAt: now() });
    try {
      const result = await fn();
      await updateJob(jobId, { state: result && result.continue ? 'queued' : 'done', result, finishedAt: now() });
    } catch (e) {
      const f = toFailureSafe(e);
      await updateJob(jobId, { state: 'failed', error: f, finishedAt: now() });
    }
  }
  function toFailureSafe(e) {
    try { return toFailure(e); } catch (x) { return { ok: false, code: null, message: 'Something went wrong. Press Retry.', detail: String(e && e.message).slice(0, 200) }; }
  }

  // ---- sample backlog ----
  let graphCache = null;
  const graph = () => (graphCache = graphCache || chunkGraph(plan()));
  const chunkBody = (run, p, by, c) => ({ body: { kind: 'sample-chunk', run, project: p, phase: c.phase, index: c.index, stage: c.stage, by } });

  async function startSample(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const info = await jira.project(p);
      const types = chooseTypes(info);
      const run = newId();
      const by = accountId(ctx);
      const total = totalItems(plan());
      await store.set('settings', `project:${p}`, { mode: 'sample', project: p });
      await reconcile({ jira, store, project: p });
      await store.set('settings', `load:${p}`, { run, project: p, state: 'running', total, types, by, startedAt: now() });
      // Every chunk creates its issues at once; the links of a chunk start when the chunks it links to are created.
      const g = graph();
      await queue.push(g.nodes.filter((c) => g.deps.get(c.id).size === 0).map((c) => chunkBody(run, p, by, c)));
      return { ok: true, run, total };
    });
  }
  async function sampleChunk(payload, jira) {
    const { run, project: p, phase, index, by } = payload;
    const stage = payload.stage || 'create';
    const state = await store.get('settings', `load:${p}`);
    if (!state || state.run !== run) return;
    const id = chunkId(phase, index, stage);
    // A second start of the same step means an earlier attempt may have written part of it.
    const recovering = !(await store.claim('claim', `${run}:started:${id}`, now())) || (payload.attempt || 0) > 0;
    const orientation = (await store.get('settings', `orient:${p}`)) || { known: false, flipped: false };
    const learned = orientation.known;
    let stats;
    try {
      stats = await loadChunk({ jira, store, project: p, types: state.types, plan: plan(), phase, index, stage, approval: { by, at: now(), via: 'load sample backlog' }, now, recovering, orientation });
    } catch (e) {
      stats = { created: 0, closed: 0, linked: 0, skipped: 0, errors: [{ source: `${phase}/${index}`, message: String(e.message || e).slice(0, 200), retry: !!(e && e.retryable) }] };
    }
    if (orientation.known && !learned) await store.set('settings', `orient:${p}`, orientation);
    // Jira said "slow down" and the wait would not fit in this job: queue the same step again a little later.
    // Everything it already wrote is skipped the next time, so nothing is created twice.
    const attempt = payload.attempt || 0;
    if (stats.errors.some((e) => e.retry) && attempt < MAX_CHUNK_ATTEMPTS) {
      await queue.push({ body: { ...payload, attempt: attempt + 1 } }, { delayInSeconds: RETRY_DELAY_SECONDS });
      return;
    }
    await store.set('job', `load:${run}:${phase}:${index}:${stage}`, { ...stats, phase, index, stage, at: now() });
    const g = graph();
    const finished = new Set((await store.list('job', `load:${run}:`)).map((r) => chunkId(r.value.phase, r.value.index, r.value.stage)));
    const ready = [];
    for (const d of g.dependents.get(id) || []) {
      if ([...g.deps.get(d)].every((x) => finished.has(x)) && (await store.claim('claim', `${run}:queued:${d}`, now()))) ready.push(g.nodes.find((c) => c.id === d));
    }
    if (ready.length) await queue.push(ready.map((c) => chunkBody(run, p, by, c)));
    if (finished.size >= g.nodes.length && (await store.claim('claim', `${run}:finish`, now()))) await store.set('settings', `load:${p}`, { ...state, state: 'done', finishedAt: now() });
  }
  async function loadStatus(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const state = await store.get('settings', `load:${p}`);
      if (!state) return { ok: true, state: 'none', total: totalItems(plan()) };
      const rows = (await store.list('job', `load:${state.run}:`)).map((r) => r.value);
      const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
      const errors = rows.flatMap((r) => r.errors || []);
      const phases = Object.fromEntries(PHASES.map((ph) => [ph, { chunks: phaseChunks(plan(), ph).length, done: rows.filter((r) => r.phase === ph && r.stage === 'create').length }]));
      const created = sum('created') + sum('skipped');
      return { ok: true, state: state.state, run: state.run, total: state.total, created, closed: sum('closed'), linked: sum('linked'), errors: errors.slice(0, 20), errorCount: errors.length, phases, startedAt: state.startedAt, finishedAt: state.finishedAt || null };
    });
  }

  // ---- recover, queue, self-test, index ----
  const projectsOf = async (p) => ((await store.get('settings', `project:${p}`)) || {}).projects || [p];
  /** Which issue types are ideas and requests in a project the team brought: what the person picked, or null for the sample. */
  const configOf = async (p) => {
    const s = (await store.get('settings', `project:${p}`)) || {};
    return s.mode === 'own' && s.config ? s.config : null;
  };

  async function startRecover(payload, ctx) {
    return guard(async () => ({ ok: true, job: await startJob('recover', { project: project(ctx) }) }));
  }
  async function recoverJob(payload, jira) {
    await runJob(payload, async () => {
      const projects = await projectsOf(payload.project);
      let graphResult = null;
      const afterCount = deps.graph ? async ({ records, issues }) => {
        const items = records.map((r) => ({
          idea: r.idea, title: issues.get(r.idea) && issues.get(r.idea).summary, people: r.people.length,
          requests: r.requests.map((k) => issues.get(k)).filter(Boolean).map((i) => ({ key: i.key, title: i.summary, url: i.url, people: i.people.length })),
        }));
        graphResult = await deps.graph.publish(items, { deadline: Date.now() + (JOB_SECONDS - 60) * 1000 });
      } : null;
      const run = await recover({ jira, store, projects, config: await configOf(payload.project), now, runId: payload.jobId, afterCount, onProgress: (progress) => updateJob(payload.jobId, { progress }) });
      return { graph: graphResult && { ok: graphResult.ok, code: graphResult.code || null, written: graphResult.written, total: graphResult.total, partial: !!graphResult.partial }, run: run.id, ideas: run.ideas, chainsWalked: run.chainsWalked, requestsAdded: run.requestsAdded, peopleAdded: run.peopleAdded, votesOnClosed: run.votesOnClosed, deadEnds: run.deadEnds.length, propertyFailures: run.propertyFailures, moves: run.moves, truncated: run.truncated, code: run.propertyFailures.length ? 'H003' : null };
    });
  }

  /**
   * What a project looks like before anything is counted: its issue types with how many issues each has, the defaults chosen
   * from them (which types are ideas, which are requests, which links count), and what was picked before.
   * Reads counts only, so it is quick on a project of any size.
   */
  async function projectShape(payload, ctx) {
    return guard(async () => {
      const p = String((payload && payload.project) || project(ctx)).trim().toUpperCase();
      const info = await jira.project(p);
      const types = (info.issueTypes || []).filter((t) => t && t.name).map((t) => ({ name: t.name, subtask: !!t.subtask }));
      const defaults = chooseDefaults(types);
      const saved = (await store.get('settings', `project:${project(ctx)}`)) || {};
      const withCounts = [];
      for (const t of types.slice(0, 20)) withCounts.push({ ...t, issues: await jira.count(`project = ${quoteJql(p)} AND issuetype = ${quoteJql(t.name)}`) });
      return { ok: true, project: p, types: withCounts, defaults, saved: saved.config || null, linkTypes: await jira.linkTypeNames().catch(() => defaults.linkTypes), minIdeas: MIN_IDEAS_RUN, minLinks: MIN_LINKS_RUN };
    });
  }
  async function useMyBacklog(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const info = await jira.project(p);
      const projects = (payload && payload.projects && payload.projects.length ? payload.projects : [p]).map(String).slice(0, 5);
      const defaults = chooseDefaults((info.issueTypes || []).map((t) => ({ name: t.name, subtask: !!t.subtask })));
      const config = normalizeConfig(payload && payload.config, defaults);
      await store.set('settings', `project:${p}`, { mode: 'own', project: p, projects, config });
      return { ok: true, config, job: await startJob('index', { project: p }) };
    });
  }
  /** Changes which types count as ideas and requests and which links count, then reads the ideas again. */
  async function saveConfig(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const settings = (await store.get('settings', `project:${p}`)) || {};
      if (settings.mode !== 'own') return { ok: false, code: 'sample-mode', message: 'The sample backlog uses fixed rules. Choose Use my backlog to pick your own.' };
      const config = normalizeConfig(payload && payload.config, settings.config);
      await store.set('settings', `project:${p}`, { ...settings, config });
      return { ok: true, config, job: await startJob('index', { project: p }) };
    });
  }
  async function indexJob(payload, jira) {
    await runJob(payload, async () => {
      const projects = await projectsOf(payload.project);
      let indexed = 0;
      const config = await configOf(payload.project);
      for (const pr of projects) indexed += (await indexIdeas({ jira, store, embedder: await deps.embedder(), project: pr, config })).indexed;
      return { indexed, minIdeas: MIN_IDEAS, tooFew: indexed < MIN_IDEAS_RUN };
    });
  }

  async function startQueue(payload, ctx) {
    return guard(async () => ({ ok: true, job: await startJob('queue', { project: project(ctx) }) }));
  }
  async function queueJob(payload, jira) {
    await runJob(payload, async () => {
      const p = payload.project;
      const index = await getIndex({ store, snapshot, vectors, project: p });
      const r = await buildQueue({ jira, store, embedder: await deps.embedder(), index, project: p, config: await configOf(p), now, answers: await heldAnswers(p) });
      await store.set('settings', `queue:${p}`, { ideas: index.docs.length, at: now() });
      return r;
    });
  }
  /** For the requests held back from the sample: which idea the public tracker closed each into. Kept out of the cards until a person decides. */
  async function heldAnswers(p) {
    const map = new Map((await store.list('sample_map')).filter((e) => e.value.project === p).map((e) => [e.id, e.value]));
    const out = new Map();
    for (const [source, v] of map) {
      if (!v.heldFor) continue;
      const idea = map.get(v.heldFor);
      if (idea) out.set(v.jira, { idea: idea.jira, source: v.heldFor, title: idea.title, url: idea.url });
    }
    return out;
  }
  async function queueList(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const meta = await store.get('settings', `queue:${p}`);
      return { ok: true, cards: await listQueue({ store, project: p }), summary: await queueSummary({ store, project: p }), note: meta ? smallProject({ ideas: meta.ideas }, { minIdeas: MIN_IDEAS_RUN }).ranking : null };
    });
  }
  async function approveCard(payload, ctx, { graphVia = 'direct' } = {}) {
    return guard(async () => {
      const out = await approve({ jira, userJira: deps.userJira, store, requestKey: payload.request, ideaKey: payload.idea, by: accountId(ctx), config: await configOf(project(ctx)), now });
      if (out.ok && !out.already && deps.graph) out.graph = await tellGraph({ request: payload.request, idea: payload.idea, people: out.people, via: graphVia });
      return out;
    });
  }
  /** Sends one approved request to the Teamwork Graph: straight away from the UI, or as a comment the Jira trigger picks up from a Rovo action. */
  async function tellGraph({ request, idea, people, via }) {
    const card = await store.get('match', request);
    const project = card && card.project;
    const doc = project ? (await getIndex({ store, snapshot, vectors, project }).catch(() => null)) : null;
    const title = doc && doc.docs.find((d) => d.key === idea) ? doc.docs.find((d) => d.key === idea).title : null;
    if (via === 'comment') {
      try { await deps.userJira.addComment(request, commentText({ idea, title, people })); return { ok: true, via: 'comment' }; } catch (e) { return { ok: false, via: 'comment', code: 'comment-failed', message: 'The note on the request did not save, so the Teamwork Graph was not updated. The count is kept.' }; }
    }
    const r = await deps.graph.publish([{ idea, title, people, requests: [{ key: request, title: card && card.title, url: card && card.sourceUrl, people: card && card.people }] }]);
    return { ok: r.ok, via: 'direct', code: r.code || null, message: r.message || null };
  }
  async function undoCard(payload, ctx) {
    return guard(async () => undo({ jira, userJira: deps.userJira, store, undoId: payload.undoId, config: await configOf(project(ctx)), now }));
  }
  async function rejectCard(payload, ctx) {
    return guard(async () => reject({ store, index: await getIndex({ store, snapshot, vectors, project: project(ctx) }), requestKey: payload.request, ideaKey: payload.idea }));
  }
  async function draftTitle(payload) { return { ok: true, title: draftIdeaTitle(payload && payload.summary) }; }
  async function createIdea(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const info = await jira.project(p);
      const config = await configOf(p);
      const ideaType = (config && config.ideaTypes[0]) || chooseTypes(info).idea;
      return newIdea({ jira, userJira: deps.userJira, store, embedder: await deps.embedder(), requestKey: payload.request, title: String(payload.title || '').slice(0, 200), ideaType, config, by: accountId(ctx), now });
    });
  }

  async function startSelfTest(payload, ctx) {
    return guard(async () => ({ ok: true, job: await startJob('selftest', { project: project(ctx) }) }));
  }
  async function selfTestJob(payload, jira) {
    await runJob(payload, async () => {
      const p = payload.project;
      const index = await getIndex({ store, snapshot, vectors, project: p });
      const result = await selfTest({ jira, embedder: await deps.embedder(), index, projects: await projectsOf(p), config: await configOf(p), minLinks: MIN_LINKS_RUN, onProgress: (progress) => updateJob(payload.jobId, { progress }) });
      await store.set('selftest_run', payload.jobId, { id: payload.jobId, at: now(), ...result });
      await store.set('settings', `last_selftest:${p}`, payload.jobId);
      return { run: payload.jobId, ...result };
    });
  }
  async function lastSelfTest(payload, ctx) {
    return guard(async () => {
      const id = await store.get('settings', `last_selftest:${project(ctx)}`);
      return { ok: true, result: id ? await store.get('selftest_run', id) : null };
    });
  }

  async function jobStatus(payload) {
    const job = await store.get('job', String(payload.id));
    return { ok: true, job: job || null };
  }

  /** Counts for the Map and the ranked list: every idea the engine has counted for this project. */
  async function counts(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const settings = (await store.get('settings', `project:${p}`)) || {};
      const keyMap = new Map((await store.list('sample_map')).filter((e) => e.value.project === p).map((e) => [e.value.jira, e.id]));
      const rows = (await store.list('idea_count')).map((r) => r.value).filter((r) => keyMap.has(r.idea) || settings.mode === 'own');
      const lastId = await store.get('settings', `last_recover:${(settings.projects || [p]).join(':')}`);
      const last = lastId ? await store.get('recover_run', lastId) : null;
      const own = settings.mode === 'own';
      const small = own ? smallProject({ ideas: rows.length, links: rows.reduce((a, r) => a + r.closedRequests + r.linkedRequests, 0) }, { minIdeas: MIN_IDEAS_RUN, minLinks: MIN_LINKS_RUN }) : { ranking: null, selftest: null };
      // Everything filed by one account: the count is real but each idea shows one person, and the screen says why.
      const everyone = new Set(rows.flatMap((r) => r.people));
      const requestsSeen = rows.reduce((a, r) => a + r.closedRequests + r.linkedRequests, 0);
      small.people = own && rows.length && requestsSeen >= 2 && everyone.size <= 1 ? 'Every idea and request was filed by the same person, so each idea counts one person. Headcount counts the people who file or comment, and cannot tell people apart when one account files everything.' : null;
      return {
        ok: true, mode: settings.mode || null, config: own ? settings.config || null : null, notes: small,
        ideas: rows.map((r) => ({ key: r.idea, source: keyMap.get(r.idea) || null, people: r.people.length, own: r.ownPeople, votes: r.votes, votesNotCounted: r.votesOnClosed + r.votesOnLinked, closed: r.closedRequests, linked: r.linkedRequests })),
        lastRecover: last ? { id: last.id, finished: last.finished, ideas: last.ideas, requestsAdded: last.requestsAdded, peopleAdded: last.peopleAdded, deadEnds: last.deadEnds, propertyFailures: last.propertyFailures } : null,
      };
    });
  }
  async function workspace(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const settings = (await store.get('settings', `project:${p}`)) || null;
      return { ok: true, project: p, mode: settings ? settings.mode : null, load: await loadStatus(payload, ctx) };
    });
  }
  async function evidence(payload, ctx) {
    return guard(async () => {
      const key = payload.issue || (ctx && ctx.extension && ctx.extension.issue && ctx.extension.issue.key);
      return getEvidence({ jira: deps.userJira || jira, store, ideaKey: key, config: await configOf(project(ctx)) });
    });
  }

  /** Map positions for the ideas of a real project, from the vectors stored when it was indexed. */
  async function layout(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const entries = (await store.list('idea_vec', `${p}:`)).map((e) => e.value);
      if (!entries.length) throw new HeadcountError('H004', p);
      const { points, clusters } = layoutClusters(entries.map((e) => unpackVector(e.titleVec)), entries.map((e) => e.title));
      return { ok: true, points: entries.map((e, i) => ({ key: e.key, title: e.title, ...points[i] })), clusters };
    });
  }

  // ---- Rovo actions and MCP tools: the same engine functions the screens use, and a yes before any write ----
  const NEEDS_YES = { ok: false, code: 'needs-confirm', message: 'This changes Jira. Ask the person to say yes first, then call this again with confirm set to "yes".' };
  const saidYes = (payload) => String((payload && payload.confirm) || '').trim().toLowerCase() === 'yes';
  /** The project an action works on: the one named, else the only project Headcount is set up in. */
  async function actionProject(payload) {
    const named = payload && payload.project && String(payload.project).trim().toUpperCase();
    if (named) return named;
    const set = (await store.list('settings', 'project:')).filter((e) => e.value && e.value.mode);
    if (set.length === 1) return set[0].value.project || set[0].id.replace(/^project:/, '');
    if (set.length > 1) throw Object.assign(new Error('more than one project'), { which: set.map((e) => e.value.project || e.id.replace(/^project:/, '')) });
    const found = await countedProjects(deps.userJira || jira);
    if (found.length === 1) return found[0];
    if (found.length > 1) throw Object.assign(new Error('more than one project'), { which: found });
    throw new HeadcountError('H004', 'no project is set up');
  }
  const actionContext = (project, context) => ({ accountId: (context && ((context.principal && context.principal.accountId) || context.accountId)) || 'rovo', extension: { project: { key: project } } });
  const readOnlyNote = (p) => `Headcount can read the counts from here. To count a request, merge ideas or run Recover, ask the Headcount agent in Jira or open Headcount in project ${p}.`;
  const onlyInJira = (p) => ({ ok: false, code: 'open-in-jira', readOnly: true, message: `Nothing was changed. This is done in Jira: open Headcount in project ${p}, or ask the Headcount agent there.` });
  /**
   * Runs one action: finds the project, turns a thrown code into its sentence. When the store has no settings for the project
   * (the app was installed in Confluence on its own, or the project is new to it), `fromJira` answers from the counts on the Jira issues, and an
   * action that changes something is refused, so a second set of counts never starts.
   */
  async function act(payload, context, fn, fromJira = null) {
    try {
      let project;
      try { project = await actionProject(payload); } catch (e) {
        if (e && e.which) return { ok: false, code: 'which-project', message: `Headcount is set up in ${e.which.join(', ')}. Say which project to use.`, projects: e.which };
        throw e;
      }
      const here = await store.get('settings', `project:${project}`);
      if (here && here.mode) return await fn(project, actionContext(project, context));
      const unread = { ok: false, code: 'unread-project', message: 'Headcount can\'t read that project in Jira. Check the project key, and that you can open the project.' };
      if (!/^[A-Z][A-Z0-9_]*$/.test(project)) return unread;
      if (!fromJira) return onlyInJira(project);
      // Jira answers 400 to a search that names a project it does not have or will not show.
      const out = await fromJira(project, deps.userJira || jira).catch((e) => { if (e && [400, 403, 404].includes(e.status)) return unread; throw e; });
      if (!out) return { ok: true, counted: false, readOnly: true, message: `Nothing is counted in ${project} yet. Open Headcount in that Jira project and press Recover.` };
      return out.ok ? { ...out, readOnly: true, note: [out.note, readOnlyNote(project)].filter(Boolean).join(' ') } : out;
    } catch (e) { return toFailure(e); }
  }
  const titlesOf = async (project) => {
    const index = await getIndex({ store, snapshot, vectors, project });
    return { index, titleOf: (key) => { const d = index.docs.find((x) => x.key === key); return d ? d.title : null; } };
  };
  /** A request typed in chat: create it in Jira as the person, give it a card, then link and count it like any other approval. */
  async function approveTyped({ text, idea, project }, ctx) {
    const req = splitRequest(text);
    if (!req.title) return { ok: false, code: 'empty-request', message: 'Give the request text, with its title on the first line.' };
    const { index } = await titlesOf(project);
    if (!index.docs.some((d) => d.key === idea)) return { ok: false, code: 'unknown-idea', message: `${idea} is not an idea in ${project}. Name an idea that which-idea returned.` };
    const info = await jira.project(project);
    const config = await configOf(project);
    const type = (config && config.requestTypes[0]) || chooseTypes(info).request;
    const at = now();
    // Rovo asks again when an action fails. The request an earlier try created is finished then, never created twice.
    const by = accountId(ctx);
    const started = (await store.list('match')).map((m) => m.value).find((m) => m.typed && m.by === by && m.project === project && m.state === 'proposed' && !m.undone && m.title === req.title && m.text === req.text);
    const request = started ? started.request : await (deps.userJira || jira).createIssue(project, type, { summary: req.title, description: [req.text, 'Created by Headcount from a request typed in chat.'].filter(Boolean).join('\n\n'), labels: [REQUEST_LABEL] });
    const [q] = await (await deps.embedder()).embed([requestEmbeddingText(req)]);
    const result = matchRequest(index, req, q, { top: 3 });
    await store.set('match', request, { request, title: req.title, text: req.text, project, sourceUrl: null, created: at, votes: 0, people: 1, proposals: result.matches.map((m) => ({ key: m.key, title: m.title, score: Math.round(m.score * 1000) / 1000 })), confidence: result.confidence, noMatch: result.noMatch, draft: draftIdeaTitle(req.title), qvec: packVector(q), state: 'proposed', typed: true, by, at, publicStatus: null, answer: null });
    const out = await approveCard({ request, idea }, ctx, { graphVia: 'comment' });
    return { ...out, request, created: true };
  }
  const askedRequest = (payload) => (payload.requestKey ? { key: payload.requestKey } : { text: payload.requestText });
  /** Questions that need the matcher's vectors: the sample's come with the app, a team's own are stored in Jira's installation. */
  async function fromSample(project, reader, fn) {
    const read = await storeFromJira({ jira: reader, project });
    if (!read) return null;
    if (!read.sample) return onlyInJira(project);
    return fn(read.store, await getIndex({ store: read.store, snapshot, vectors, project }));
  }
  const askersOf = (key, e) => ({
    ok: true, counted: true, idea: key, title: e.title, people: e.people, howCounted: howCounted(e), ownPeople: e.ownPeople, foundPeople: e.foundPeople, votesNotCounted: e.votesNotCounted, votesNote: votesNote(e.votesNotCounted),
    requests: e.requests.slice(0, 10).map((r) => ({ key: r.key, title: r.title, closed: r.closed, people: r.people })), moreRequests: Math.max(0, e.requests.length - 10),
    people_list: e.rows.slice(0, 20).map((r) => ({ who: r.name || r.id, onIdea: r.onIdea, through: r.via.slice(0, 2).map((v) => `${v.role} ${v.request}`) })),
  });
  const askedIdea = (payload) => String(payload.ideaKey || '').trim().toUpperCase();
  const NO_IDEA = { ok: false, code: 'empty-idea', message: 'Give the idea key, for example JRACLOUD-87269.' };
  const actions = {
    whichIdea: (payload, context) => act(payload, context, async (project) => {
      const { index } = await titlesOf(project);
      return findIdea({ index, embedder: await deps.embedder(), store, jira: deps.userJira || jira, request: askedRequest(payload) });
    }, async (project, reader) => fromSample(project, reader, async (kept, index) => findIdea({ index, embedder: await deps.embedder(), store: kept, jira: reader, request: askedRequest(payload) }))),
    whoIsAsking: (payload, context) => act(payload, context, async (project, ctx) => {
      const key = askedIdea(payload);
      if (!key) return NO_IDEA;
      const e = await evidence({ issue: key }, ctx);
      if (!e.ok || !e.counted) return e.ok ? { ok: true, counted: false, idea: key, message: `${key} has not been counted yet. Run Recover first.` } : e;
      return askersOf(key, e);
    }, async (project, reader) => {
      const key = askedIdea(payload);
      if (!key) return NO_IDEA;
      if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) return { ok: false, code: 'unknown-idea', message: `${key} is not an issue key. Give the idea key, for example HD-33.` };
      const found = await ideaFromJira({ jira: reader, ideaKey: key, now });
      if (!found) return { ok: true, counted: false, idea: key, message: `${key} has not been counted yet. Open Headcount in project ${project} in Jira and press Recover.` };
      if (found.store) return askersOf(key, await getEvidence({ jira: reader, store: found.store, ideaKey: key }));
      const own = (found.value.sources && found.value.sources.idea) || 0;
      const n = { people: found.value.people, ownPeople: own, foundPeople: found.value.people - own };
      return { ok: true, counted: true, idea: key, title: found.title, ...n, howCounted: howCounted(n), votesNotCounted: found.value.votes_unresolved || 0, votesNote: votesNote(found.value.votes_unresolved || 0), requests: [], moreRequests: ((found.value.sources || {}).closed_requests || 0) + ((found.value.sources || {}).linked_requests || 0), people_list: [], note: `The requests are listed on ${key} in Jira, in its Headcount section.` };
    }),
    demandShift: (payload, context) => act(payload, context, async (project) => {
      const { titleOf } = await titlesOf(project);
      return projectShift(project, { days: payload.days, titleOf, reader: deps.userJira || jira });
    }, async (project, reader) => {
      const read = await storeFromJira({ jira: reader, project });
      if (!read) return null;
      const source = new Map((await read.store.list('sample_map')).map((e) => [e.value.jira, e.id]));
      const shift = await shiftOf({ store: read.store, days: payload.days, now, titleOf: read.titleOf, project, projects: [project], tie: (key) => source.get(key) || key });
      // What was approved, how many requests were counted and how many still wait are kept in Jira's installation: left out, never shown as 0.
      return { ...shift, approvedRequests: null, ideasGained: null, stillUnmatched: null, lastRecover: shift.lastRecover && { ...shift.lastRecover, requestsCounted: null } };
    }),
    findRepeatIdeas: (payload, context) => act(payload, context, async (project) => repeatIdeasOf(project, payload),
      async (project, reader) => fromSample(project, reader, async (kept, index) => findRepeats({ index, limit: repeatLimit(payload) }))),
    approveMatch: (payload, context) => act(payload, context, async (project, ctx) => {
      if (!saidYes(payload)) return { ...NEEDS_YES, message: payload.requestKey ? NEEDS_YES.message : 'This creates a request in Jira from the words you were given and counts it toward the idea. Ask the person to say yes, then call this again with confirm set to "yes".' };
      const idea = String(payload.ideaKey || '').trim().toUpperCase();
      const typed = String(payload.requestText || '').trim();
      if (!payload.requestKey && !typed) return { ok: false, code: 'empty-request', message: 'Give the request key, or the request text to create it in Jira, and the idea key to link.' };
      if (!idea) return { ok: false, code: 'empty-idea', message: 'Give the key of the idea to count the request toward.' };
      if (payload.requestKey) {
        const request = String(payload.requestKey).trim().toUpperCase();
        if (!(await store.get('match', request))) return { ok: false, code: 'not-in-queue', message: `${request} is not in the morning queue yet. Open the Morning queue in Headcount so it is matched, then ask again, or leave the key out and give the request text to create it.` };
        return approveCard({ request, idea }, ctx, { graphVia: 'comment' });
      }
      return approveTyped({ text: typed, idea, project }, ctx);
    }),
    recoverDemand: (payload, context) => act(payload, context, async (project, ctx) => {
      if (!saidYes(payload)) return NEEDS_YES;
      return startRecover({}, ctx);
    }),
    draftIdea: (payload, context) => act(payload, context, async (project, ctx) => {
      const key = String(payload.requestKey || '').trim().toUpperCase();
      const card = key ? await store.get('match', key) : null;
      if (!card) return { ok: false, code: 'unknown-request', message: 'That request is not in the morning queue. Run the queue first, then name a request from it.' };
      const title = String(payload.title || '').trim() || draftIdeaTitle(card.title);
      if (!saidYes(payload)) return { ok: true, created: false, request: key, draft: title, message: `Draft idea title: "${title}". Ask the person to say yes to create it.` };
      return createIdea({ request: key, title }, ctx);
    }),
  };
  const yes = (v) => /^(yes|true)$/i.test(String(v || '').trim());
  actions.mergeIdeas = (payload, context) => act(payload, context, async (project, ctx) => {
    if (!saidYes(payload)) return { ...NEEDS_YES, message: 'This merges two ideas in Jira. Ask the person which idea to keep and which to merge into it, show what will move, and ask them to say yes. Then call this again with confirm set to "yes". Without it, nothing changes.' };
    return mergeNow({ keep: payload.keepKey, other: payload.mergeKey, close: yes(payload.close) }, ctx);
  });
  const repeatLimit = (payload) => Math.min(20, Number(payload && payload.limit) || 10);
  async function repeatIdeasOf(project, payload) {
    const { index } = await titlesOf(project);
    return findRepeats({ index, limit: repeatLimit(payload) });
  }

  // ---- Settings and the weekly page ----
  const SPACE_KEY = /^[A-Za-z0-9~][A-Za-z0-9._-]{0,254}$/;
  async function settingsOf(project) {
    const weekly = (await store.get('settings', `weekly:${project}`)) || {};
    const pages = (await store.list('weekly_page', `${project}:`)).map((e) => e.value).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return { project, weeklySpace: weekly.space || '', lastWeekly: pages[0] ? { week: pages[0].week, state: pages[0].state, title: pages[0].title || null, space: pages[0].space } : null };
  }
  async function getSettings(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      return { ok: true, ...(await settingsOf(p)), graphConnected: deps.graph ? await deps.graph.connected() : false, jql: DEMAND_JQL };
    });
  }
  async function saveSettings(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const space = String((payload && payload.weeklySpace) || '').trim();
      if (space && !SPACE_KEY.test(space)) return { ok: false, code: 'bad-space', message: 'A Confluence space key is letters and numbers, for example PROD. Check the key in Settings.' };
      await store.set('settings', `weekly:${p}`, { space });
      return { ok: true, ...(await settingsOf(p)) };
    });
  }
  /** What moved in one project, with the places in the same order the Map uses (the sample is ordered by its public keys). */
  async function projectShift(p, { days, titleOf, reader = jira }) {
    const source = new Map((await store.list('sample_map')).filter((e) => e.value.project === p).map((e) => [e.value.jira, e.id]));
    const config = await configOf(p);
    return shiftOf({
      store, days, now, titleOf, project: p, projects: await projectsOf(p), tie: (key) => source.get(key) || key,
      waiting: async () => (await findCandidates({ jira: reader, store, project: p, config })).length,
    });
  }
  async function weeklyFor(p, space, refresh = false) {
    return writeWeekly({
      confluence: deps.confluence, store, project: p, space, now, refresh,
      build: async () => {
        const { index, titleOf } = await titlesOf(p);
        return { shift: await projectShift(p, { days: 7, titleOf }), repeats: findRepeats({ index, limit: 5 }) };
      },
    });
  }
  /** The button: write this week's page now. Pressing it again brings the same page up to date. */
  async function writeWeeklyNow(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const { weeklySpace } = await settingsOf(p);
      if (!weeklySpace) return NO_SPACE;
      if (!deps.confluence) return { ok: false, code: 'confluence-unavailable', message: 'Headcount could not write to Confluence. Ask a site admin to install the app in Confluence.' };
      return weeklyFor(p, weeklySpace, true);
    });
  }
  /** The scheduled trigger: one page for each project that has a space picked. */
  async function runWeekly() {
    const out = [];
    for (const e of await store.list('settings', 'weekly:')) {
      if (!e.value || !e.value.space) continue;
      const p = e.id.replace(/^weekly:/, '');
      out.push({ project: p, ...(deps.confluence ? await weeklyFor(p, e.value.space).catch((x) => toFailureSafe(x)) : { ok: false, code: 'confluence-unavailable' }) });
    }
    return out;
  }


  // ---- The Confluence macro and the admin page ----
  /** The top ideas by people for a project: the table the macro draws. Works from any page, so the project comes in the payload. */
  async function topDemand(payload) {
    return guard(async () => {
      let p = String((payload && payload.project) || '').trim().toUpperCase();
      // Jira answers 400 to a search that names a project it does not have or will not show.
      const unread = { ok: false, code: 'unread-project', message: `Headcount can't read ${p || 'your projects'} in Jira. Check the project key in the macro settings, and that Headcount is installed in Jira on this site.` };
      const read = (promise) => promise.catch((e) => { if (e && [400, 401, 403, 404].includes(e.status)) return null; throw e; });
      if (p && !/^[A-Z][A-Z0-9_]*$/.test(p)) return unread;
      if (!p) {
        const found = await read(countedProjects(jira));
        if (!found) return unread;
        if (!found.length) return { ok: false, code: 'not-counted', message: 'Nothing is counted yet. Open Headcount in a Jira project and press Recover.' };
        if (found.length > 1) return { ok: false, code: 'which-project', message: `Headcount has counts in ${found.join(', ')}. Choose the project in the macro settings.`, projects: found };
        p = found[0];
      }
      const top = await read(topIdeas({ jira, project: p, limit: payload && payload.limit }));
      if (!top) return unread;
      if (!top.total) return { ok: false, code: 'not-counted', message: `Nothing is counted in ${p} yet. Open Headcount in the project and press Recover.` };
      return { ok: true, project: p, ...top };
    });
  }
  /** What a Jira admin sees: where Headcount is set up, the graph, the weekly pages and the JQL. */
  async function adminOverview() {
    return guard(async () => {
      const set = (await store.list('settings', 'project:')).filter((e) => e.value && e.value.mode);
      const projects = [];
      for (const e of set) {
        const p = e.value.project || e.id.replace(/^project:/, '');
        const s = await settingsOf(p);
        projects.push({ project: p, mode: e.value.mode, weeklySpace: s.weeklySpace, lastWeekly: s.lastWeekly });
      }
      projects.sort((a, b) => a.project.localeCompare(b.project));
      return { ok: true, graphConnected: deps.graph ? await deps.graph.connected() : false, projects, jql: DEMAND_JQL };
    });
  }

  // ---- merging repeat ideas: the same functions serve the buttons and the Rovo action ----
  async function repeatIdeas(payload, ctx) {
    return guard(async () => {
      const p = project(ctx);
      const { index } = await titlesOf(p);
      const found = findRepeats({ index, limit: Math.min(50, Number(payload && payload.limit) || 20) });
      const counts = new Map((await store.list('idea_count')).map((r) => [r.id, r.value]));
      const people = (k) => (counts.has(k) ? counts.get(k).people.length : null);
      return { ...found, pairs: found.pairs.map((x) => ({ ...x, a: { ...x.a, people: people(x.a.key) }, b: { ...x.b, people: people(x.b.key) } })) };
    });
  }
  async function mergePreview(payload, ctx) {
    return guard(async () => previewMerge({ jira: deps.userJira || jira, store, keep: payload.keep, other: payload.other, config: await configOf(project(ctx)), now }));
  }
  async function mergeNow(payload, ctx) {
    return guard(async () => runMerge({ jira, userJira: deps.userJira, store, keep: payload.keep, other: payload.other, close: !!payload.close, by: accountId(ctx), config: await configOf(project(ctx)), now }));
  }
  async function mergeUndoNow(payload, ctx) {
    return guard(async () => undoMerge({ jira, userJira: deps.userJira, store, undoId: payload.undoId, config: await configOf(project(ctx)), now }));
  }

  const resolvers = { topDemand, adminOverview, repeatIdeas, mergePreview, mergeIdeas: mergeNow, mergeUndo: mergeUndoNow, projectShape, saveConfig, getSettings, saveSettings, writeWeekly: writeWeeklyNow, layout, workspace, startSample, loadStatus, startRecover, useMyBacklog, startQueue, queueList, approve: approveCard, undo: undoCard, reject: rejectCard, draftTitle, createIdea, startSelfTest, lastSelfTest, jobStatus, counts, evidence };

  /** The queue consumer: one entry point for every job. */
  async function consume(event) {
    const payload = (event && (event.body || event.payload)) || event || {};
    const base = deps.jobJira || jira;
    // Every Jira call in a job retries on 429 and 503, and stops waiting before the job's own time runs out.
    const limited = base.withDeadline ? base.withDeadline(Date.now() + JOB_SECONDS * 1000) : base;
    switch (payload.kind) {
      case 'sample-chunk': return sampleChunk(payload, limited);
      case 'recover': return recoverJob(payload, limited);
      case 'index': return indexJob(payload, limited);
      case 'queue': return queueJob(payload, limited);
      case 'selftest': return selfTestJob(payload, limited);
      default: return undefined;
    }
  }

  return { resolvers, actions, runWeekly, consume, sample: { total: totalItems(plan()), steps: graph().nodes.length, snapshot, vectors, heldBack: prepared.heldBack } };
}

module.exports = { createEngine, SAMPLE_LABEL };
