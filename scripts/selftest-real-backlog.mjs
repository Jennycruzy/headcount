// Runs the own-backlog path offline on the generated real-project backlog, with the real model: Epics as ideas, ADF descriptions,
// one "relates to" link per request, then index, Recover and the self-test, over an in-memory Jira. Prints the numbers.
// Usage: node scripts/selftest-real-backlog.mjs [--one-account]   (needs the model files: npm run fetch-model)
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './lib/tracker.mjs';
import { buildBacklog } from './lib/real-backlog.mjs';

const require = createRequire(import.meta.url);
const { harness } = require(path.join(ROOT, 'test/helpers/harness.js'));
const S = require(path.join(ROOT, 'test/helpers/shapes.js'));
const { tinySnapshot, tinyVectors } = require(path.join(ROOT, 'test/helpers/fixtures.js'));
const { createEmbedder } = require(path.join(ROOT, 'src/matcher/embedder.js'));
const embedder = await createEmbedder(require(path.join(ROOT, 'src/matcher/generated')));
const oneAccount = process.argv.includes('--one-account');
const backlog = buildBacklog();
const snap = tinySnapshot();
const t = harness({ snapshot: snap, vectors: tinyVectors(snap), embedder, project: 'PROJ', jiraOptions: { issueTypes: ['Epic', 'Story', 'Bug', 'Task', 'Subtask'] }, minIdeas: 10, minLinks: 20 });
const keys = backlog.ideas.map((i) => S.add(t.fake, 'PROJ', { type: 'Epic', summary: i.summary, description: S.adf(i.description), reporter: 'owner' }));
let ms = 0;
backlog.requests.forEach((r, n) => {
  const k = S.add(t.fake, 'PROJ', { type: r.type, summary: r.summary, description: S.adf(r.description), reporter: oneAccount ? 'owner' : `person-${n % 37}`, status: r.closed ? S.DONE : S.OPEN, resolution: r.closed ? 'Done' : null, created: new Date(Date.UTC(2026, 11, 16, 20, 0, 0) + (ms += 350)).toISOString().replace('Z', '+0000') });
  t.fake.link('Relates', k, keys[r.idea]);
});
await t.call('useMyBacklog'); await t.queue.idle();
await t.call('startRecover'); await t.queue.idle();
await t.call('startSelfTest'); await t.queue.idle();
const { result: r } = await t.call('lastSelfTest');
const { lastRecover, notes } = await t.call('counts');
const w = (x) => `${x.right} of ${x.n}`;
console.log(`n=${r.n}  replay first ${r.replay.firstPick}% top3 ${r.replay.top3}% | keyword ${r.keyword.firstPick}% / ${r.keyword.top3}% | cold first ${r.cold.firstPick}% top3 ${r.cold.top3}% | cold keyword ${r.keywordCold.firstPick}% / ${r.keywordCold.top3}%`);
console.log(`very likely right: replay ${w(r.byWord['very likely'])}, cold ${w(r.byWordCold['very likely'])}; likely: replay ${w(r.byWord.likely)}, cold ${w(r.byWordCold.likely)}`);
console.log(`recover: ${lastRecover.requestsAdded} requests, ${lastRecover.peopleAdded} people added${notes.people ? ` (${notes.people})` : ''}`);
