// The one file every function points at (a second handler file would bundle a second copy of the model).
const api = require('@forge/api');
const { kvs, WhereConditions } = require('@forge/kvs');
const { Queue } = require('@forge/events');
const Resolver = require('@forge/resolver').default;
const { createEmbedder } = require('./matcher/embedder');
const { matchRequest, requestEmbeddingText } = require('./matcher/matcher');
const { buildSampleIndex } = require('./sample');
const { createEngine } = require('./engine/engine');
const { createJira } = require('./engine/jira');
const { createStore } = require('./engine/store');
const { createGraph } = require('./engine/graph');
const { createConfluence } = require('./engine/weekly');
const { peopleAskingValues, askingFieldType, peopleStatus } = require('./engine/field');
const { reportPersonalData } = require('./engine/privacy');
const snapshot = require('../app/sample/snapshot.json');
const vectors = require('../app/sample/vectors.json');

const MODEL = 'bge-small-en-v1.5 (8-bit)';
const { route } = api;

let embedderPromise = null;
let index = null;

/** Loads the model once per function instance. */
function embedder() {
  if (!embedderPromise) embedderPromise = createEmbedder(require('./matcher/generated'));
  return embedderPromise;
}

function sampleIndex() {
  if (!index) index = buildSampleIndex(engine.sample.snapshot, engine.sample.vectors);
  return index;
}

const teamworkGraph = createGraph({ graph: require('@forge/teamwork-graph').graph, kv: kvs });

// The type Jira gives this app's own "People asking" field, which differs between environments. One lookup per instance.
const asking = { id: null, custom: () => askingFieldType(api.getAppContext()) };

const engine = createEngine({
  graph: teamworkGraph,
  confluence: createConfluence((r, init) => api.asApp().requestConfluence(r, init), route),
  // Resolvers have 25 s, so they wait at most 8 s in total on a 429 or 503; queue jobs have 300 s.
  jira: createJira((r, init) => api.asApp().requestJira(r, init), route, { maxWaitMs: 8000, asking }),
  jobJira: createJira((r, init) => api.asApp().requestJira(r, init), route, { asking }),
  userJira: createJira((r, init) => api.asUser().requestJira(r, init), route, { maxWaitMs: 8000 }),
  store: createStore(kvs, WhereConditions),
  queue: new Queue({ key: 'headcount-index' }),
  embedder,
  snapshot,
  vectors,
});

const resolver = new Resolver();

resolver.define('health', async () => ({ ready: true, ideas: engine.sample.snapshot.ideas.length, model: MODEL }));

/** Try the matcher on any request text against the 302 sample ideas. */
resolver.define('match', async ({ payload }) => {
  const title = String((payload && payload.title) || '').trim().slice(0, 300);
  const text = String((payload && payload.text) || '').trim().slice(0, 1000);
  if (!title) return { matches: [], confidence: 'no match', noMatch: true, ideas: sampleIndex().docs.length, tookMs: 0 };
  const started = Date.now();
  const [q] = await (await embedder()).embed([requestEmbeddingText({ title, text })]);
  const result = matchRequest(sampleIndex(), { title, text }, q, { top: 5 });
  return { ...result, ideas: sampleIndex().docs.length, tookMs: Date.now() - started };
});

for (const [name, fn] of Object.entries(engine.resolvers)) {
  resolver.define(name, async ({ payload, context }) => fn(payload || {}, context));
}

exports.handler = resolver.getDefinitions();
exports.consumer = (event) => engine.consume(event);

// ---- Rovo agent actions and MCP tools (one function each; they call the same engine as the screens) ----
exports.whichIdea = (payload, context) => engine.actions.whichIdea(payload || {}, context);
exports.whoIsAsking = (payload, context) => engine.actions.whoIsAsking(payload || {}, context);
exports.demandShift = (payload, context) => engine.actions.demandShift(payload || {}, context);
exports.findRepeatIdeas = (payload, context) => engine.actions.findRepeatIdeas(payload || {}, context);
exports.approveMatch = (payload, context) => engine.actions.approveMatch(payload || {}, context);
exports.recoverDemand = (payload, context) => engine.actions.recoverDemand(payload || {}, context);
exports.mergeIdeas = (payload, context) => engine.actions.mergeIdeas(payload || {}, context);
exports.draftIdea = (payload, context) => engine.actions.draftIdea(payload || {}, context);

// ---- Teamwork Graph ----
exports.onConnectionChange = (request) => teamworkGraph.onConnectionChange(request);

/** A comment was added in Jira: the note Headcount leaves after a Rovo approval is read back and written to the graph. */
exports.onComment = (event) => teamworkGraph.fromComment(event, async (issueKey, commentId) => {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`);
  return res.ok ? (await res.json()).body : null;
});

// ---- The weekly page: "Demand this week", in the space an admin picks in Settings ----
exports.weekly = () => engine.runWeekly();

// ---- Personal data: once a week the stored account ids are reported to Atlassian and closed accounts are erased ----
exports.reportPersonalData = () => reportPersonalData({ store: createStore(kvs, WhereConditions), report: (accounts) => api.privacy.reportPersonalData(accounts) });

// ---- The "People asking" field: Jira asks for the values of the issues on screen, from the property Recover writes ----
const readIssueProperty = async (issueId, name) => {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueId}/properties/${name}`);
  return res.ok ? (await res.json()).value : null;
};
exports.peopleAsking = (arg) => peopleAskingValues(arg, readIssueProperty);

// ---- The number beside "Headcount" on each idea's page ----
exports.peopleStatus = (payload) => peopleStatus(payload, readIssueProperty);
