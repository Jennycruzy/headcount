'use strict';
const { createFakeJira, MemoryQueue } = require('./fake-jira');
const { createJira } = require('../../src/engine/jira');
const { createMemoryStore } = require('../../src/engine/store');
const { createEngine } = require('../../src/engine/engine');

/** An engine over a fake Jira, an in-memory store and a queue that runs jobs in the background. */
function harness({ snapshot, vectors, embedder, jiraOptions = {}, project = 'HC', retry = {}, split = { held: 0, recent: Infinity }, graph = undefined, confluence = undefined, minLinks = 1, minIdeas = 1 }) {
  const fake = createFakeJira({ projects: [project], issueTypes: ['Task', 'Bug', 'Subtask', 'Suggestion'], ...jiraOptions });
  const store = createMemoryStore();
  const waits = [];
  const retryOptions = { sleep: async () => {}, onWait: (ms) => waits.push(ms), ...retry };
  const jira = createJira(fake.request, fake.route, retryOptions);
  const userJira = createJira(fake.request, fake.route, retryOptions);
  let n = 0;
  const holder = {};
  const queue = new MemoryQueue((e) => holder.engine.consume(e));
  const pushed = [];
  const realPush = queue.push.bind(queue);
  queue.push = (events, options) => { pushed.push({ events: [].concat(events), options }); return realPush(events); };
  const engine = createEngine({ graph, confluence, jira, userJira, store, queue, embedder: async () => embedder, snapshot, vectors, split, minLinks, minIdeas, newId: () => `id${++n}`, now: () => '2026-12-16T12:00:00.000Z' });
  holder.engine = engine;
  const ctx = { accountId: 'user-1', extension: { project: { key: project } } };
  const call = (name, payload = {}, context = ctx) => engine.resolvers[name](payload, context);
  return { fake, store, jira, userJira, queue, engine, call, ctx, project, waits, pushed };
}

module.exports = { harness };
