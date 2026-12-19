// Runs the self-test on the bundled sample, offline: the real engine and matcher over an in-memory Jira.
// Writes evidence/selftest.json, which the README and the "How we know" page read. Needs the model files (npm run fetch-model).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './lib/tracker.mjs';

const require = createRequire(import.meta.url);
const { harness } = require(path.join(ROOT, 'test/helpers/harness.js'));
const { selfTest } = require(path.join(ROOT, 'src/engine/selftest.js'));
const { getIndex } = require(path.join(ROOT, 'src/engine/matching.js'));
const { createEmbedder } = require(path.join(ROOT, 'src/matcher/embedder.js'));
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const embedder = await createEmbedder(require(path.join(ROOT, 'src/matcher/generated')));
const t = harness({ split: {}, snapshot: read('app/sample/snapshot.json'), vectors: read('app/sample/vectors.json'), embedder });
await t.call('startSample'); await t.queue.idle();
await t.call('startSelfTest'); await t.queue.idle();
const { result } = await t.call('lastSelfTest');
const sourceOf = new Map((await t.store.list('sample_map')).map((e) => [e.value.jira, e.id]));
const pub = (k) => sourceOf.get(k) || k;

// The same replay over every closed request of the sample, not only the 100 the app has time for: a steadier number for each word.
const index = await getIndex({ store: t.store, snapshot: t.engine.sample.snapshot, vectors: t.engine.sample.vectors, project: t.project });
const every = await selfTest({ jira: t.jira, embedder, index, projects: [t.project], max: Infinity });

// The Morning queue cards that have a public answer: how often the first proposal, under each word, is that answer.
await t.call('startQueue'); await t.queue.idle();
const answers = new Map((await t.store.list('match')).map((m) => [m.value.request, m.value.answer]));
const { cards } = await t.call('queueList');
const queueRows = cards.filter((c) => answers.get(c.request)).map((c) => ({ request: pub(c.request), word: c.confidence, answer: answers.get(c.request).source, place: c.proposals.findIndex((p) => p.key === answers.get(c.request).idea) + 1 }));
const queueWords = {};
for (const w of Object.keys(result.byWord)) { const g = queueRows.filter((r) => r.word === w); queueWords[w] = { n: g.length, right: g.filter((r) => r.place === 1).length }; }
const out = {
  note: 'Self-test on the bundled sample: 100 closed requests picked by the first 100 of sha256(public key), replayed in the order they were filed. Each is matched with only the links that existed before it was filed. Written by npm run selftest-sample.',
  sample: read('app/sample/snapshot.json').fetched,
  n: result.n,
  filedFrom: result.filedFrom,
  filedTo: result.filedTo,
  replay: result.replay,
  keyword: result.keyword,
  cold: result.cold,
  keywordCold: result.keywordCold,
  byWord: result.byWord,
  byWordCold: result.byWordCold,
  every: {
    n: every.n, replay: every.replay, keyword: every.keyword, byWord: every.byWord,
    veryLikelyMisses: every.misses.filter((m) => m.confidence === 'very likely').map((m) => ({ request: m.publicKey, title: m.title, truth: pub(m.truth.key), picked: pub(m.picked.key), inTop3: m.inTop3 })),
  },
  queue: { n: queueRows.length, byWord: queueWords, rows: queueRows },
  misses: result.misses.map((m) => ({ ...m, request: pub(m.request), truth: { ...m.truth, key: pub(m.truth.key) }, picked: m.picked && { ...m.picked, key: pub(m.picked.key) } })),
  rows: result.rows.map((r) => ({ ...r, margin: Math.round(r.margin * 1000) / 1000, score: Math.round(r.score * 1000) / 1000 })),
};
fs.writeFileSync(path.join(ROOT, 'evidence/selftest.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`self-test n=${out.n} as it would have happened: first ${out.replay.firstPick}% top3 ${out.replay.top3}% | keyword ${out.keyword.firstPick}% / ${out.keyword.top3}% | cold: ${out.cold.firstPick}% / ${out.cold.top3}% | cold keyword ${out.keywordCold.firstPick}% / ${out.keywordCold.top3}% | misses ${out.misses.length}`);

// README block, written from the same numbers.
const readme = path.join(ROOT, 'README.md');
const text = fs.readFileSync(readme, 'utf8');
const a = '<!-- selftest:start -->'; const b = '<!-- selftest:end -->';
if (text.includes(a) && text.includes(b)) {
  const share = (w) => Math.round((1000 * w.right) / w.n) / 10;
  const word = (w) => `${w.right} of ${w.n}`;
  const block = [
    `Replayed in the order the ${out.n} requests were filed (${out.filedFrom} to ${out.filedTo}). Each request is matched using only the links that existed before it was filed: earlier requests of the same idea count, later ones and the request itself are hidden. Keyword search gets the same text.`,
    '',
    '| Search | First pick | Top 3 |', '|---|---|---|',
    `| Headcount, as it would have happened | ${out.replay.firstPick}% | ${out.replay.top3}% |`,
    `| Keyword search, same text | ${out.keyword.firstPick}% | ${out.keyword.top3}% |`,
    `| Headcount, harder run (the idea's past requests hidden) | ${out.cold.firstPick}% | ${out.cold.top3}% |`,
    `| Keyword search, harder run (idea titles only) | ${out.keywordCold.firstPick}% | ${out.keywordCold.top3}% |`,
    '',
    `Right when each word is shown, as it would have happened: very likely ${word(out.byWord['very likely'])}, likely ${word(out.byWord.likely)}, check ${word(out.byWord.check)}, no match ${word(out.byWord['no match'])}. ${out.misses.length} misses, ${out.misses.filter((m) => m.inTop3).length} of them with the right idea in the top 3.`,
    '',
    `The same replay over all ${out.every.n} closed requests of the sample gives the steadier number: "very likely" was right ${word(out.every.byWord['very likely'])} times (${share(out.every.byWord['very likely'])}%), "likely" ${word(out.every.byWord.likely)} (${share(out.every.byWord.likely)}%). First pick ${out.every.replay.firstPick}% against ${out.every.keyword.firstPick}% for keyword search. On the ${out.queue.n} Morning queue cards that have a public answer, "very likely" was right ${word(out.queue.byWord['very likely'])} times. Every wrong "very likely" is listed in \`evidence/selftest.json\`.`,
  ].join('\n');
  fs.writeFileSync(readme, text.slice(0, text.indexOf(a) + a.length) + '\n' + block + '\n' + text.slice(text.indexOf(b)));
}
