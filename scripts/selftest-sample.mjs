// Runs the self-test on the bundled sample, offline: the real engine and matcher over an in-memory Jira.
// Writes evidence/selftest.json, which the README and the "How we know" page read. Needs the model files (npm run fetch-model).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './lib/tracker.mjs';

const require = createRequire(import.meta.url);
const { harness } = require(path.join(ROOT, 'test/helpers/harness.js'));
const { createEmbedder } = require(path.join(ROOT, 'src/matcher/embedder.js'));
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const embedder = await createEmbedder(require(path.join(ROOT, 'src/matcher/generated')));
const t = harness({ split: {}, snapshot: read('app/sample/snapshot.json'), vectors: read('app/sample/vectors.json'), embedder });
await t.call('startSample'); await t.queue.idle();
await t.call('startSelfTest'); await t.queue.idle();
const { result } = await t.call('lastSelfTest');
const sourceOf = new Map((await t.store.list('sample_map')).map((e) => [e.value.jira, e.id]));
const pub = (k) => sourceOf.get(k) || k;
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
  const word = (w) => `${w.right} of ${w.n}`;
  const block = [
    `Replayed in the order the ${out.n} requests were filed (${out.filedFrom} to ${out.filedTo}). Each request is matched using only the links that existed before it was filed: earlier requests of the same idea count, later ones and the request itself are hidden. Keyword search gets the same text.`,
    '',
    '| Search | First pick | Top 3 |', '|---|---|---|',
    `| Headcount, as it would have happened | ${out.replay.firstPick}% | ${out.replay.top3}% |`,
    `| Keyword search, same text | ${out.keyword.firstPick}% | ${out.keyword.top3}% |`,
    `| Headcount, cold (every request taken off its idea) | ${out.cold.firstPick}% | ${out.cold.top3}% |`,
    `| Keyword search, cold (idea titles only) | ${out.keywordCold.firstPick}% | ${out.keywordCold.top3}% |`,
    '',
    `Right when each word is shown, as it would have happened: very likely ${word(out.byWord['very likely'])}, likely ${word(out.byWord.likely)}, check ${word(out.byWord.check)}, no match ${word(out.byWord['no match'])}. ${out.misses.length} misses, ${out.misses.filter((m) => m.inTop3).length} of them with the right idea in the top 3.`,
  ].join('\n');
  fs.writeFileSync(readme, text.slice(0, text.indexOf(a) + a.length) + '\n' + block + '\n' + text.slice(text.indexOf(b)));
}
