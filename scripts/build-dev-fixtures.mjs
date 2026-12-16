// Runs the real engine, with the real matcher, over the sample on an in-memory Jira, and saves the morning queue and
// the self-test result for the dev harness (the screenshots). Needs the model files (npm run fetch-model).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './lib/tracker.mjs';

const require = createRequire(import.meta.url);
const { harness } = require(path.join(ROOT, 'test/helpers/harness.js'));
const { createEmbedder } = require(path.join(ROOT, 'src/matcher/embedder.js'));
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const embedder = await createEmbedder(require(path.join(ROOT, 'src/matcher/generated')));
const t = harness({ snapshot: read('app/sample/snapshot.json'), vectors: read('app/sample/vectors.json'), embedder });
await t.call('startSample'); await t.queue.idle();
await t.call('startRecover'); await t.queue.idle();
await t.call('startQueue'); await t.queue.idle();
await t.call('startSelfTest'); await t.queue.idle();
const sourceOf = new Map((await t.store.list('sample_map')).map((e) => [e.value.jira, e.id]));
const { cards } = await t.call('queueList');
const queue = cards.map((c) => ({ ...c, request: sourceOf.get(c.request), proposals: c.proposals.map((p) => ({ ...p, key: sourceOf.get(p.key) })) }));
const { result } = await t.call('lastSelfTest');
const fix = (m) => ({ ...m, request: m.request, truth: m.truth, picked: m.picked });
const jiraToSource = (k) => sourceOf.get(k) || k;
const selftest = { ...result, misses: result.misses.map((m) => ({ ...fix(m), request: jiraToSource(m.request), truth: { ...m.truth, key: jiraToSource(m.truth.key) }, picked: m.picked && { ...m.picked, key: jiraToSource(m.picked.key) } })) };
const [run] = (await t.store.list('recover_run')).map((r) => r.value);
const moves = run.moves.map((m) => ({ ...m, idea: jiraToSource(m.idea) }));
const { matchRequest, requestEmbeddingText } = require(path.join(ROOT, 'src/matcher/matcher.js'));
const { buildSampleIndex } = require(path.join(ROOT, 'src/sample.js'));
const sampleIdx = buildSampleIndex(read('app/sample/snapshot.json'), read('app/sample/vectors.json'));
const demo = {};
for (const title of ['Dark mode for the Jira mobile app on Android']) {
  const [q] = await embedder.embed([requestEmbeddingText({ title, text: '' })]);
  demo[title] = { ...matchRequest(sampleIdx, { title, text: '' }, q, { top: 5 }), ideas: sampleIdx.docs.length, tookMs: 41 };
}
const dir = path.join(ROOT, 'static/headcount-ui/dev/generated');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'engine-output.json'), JSON.stringify({ demo, queue, selftest, recover: { requestsAdded: run.requestsAdded, peopleAdded: run.peopleAdded, chainsWalked: run.chainsWalked, deadEnds: run.deadEnds.length, moves } }));
console.log('queue', queue.length, 'selftest n', selftest.n, 'first', selftest.firstPick, 'cold', selftest.cold.firstPick, 'keyword', selftest.keywordFirst);
