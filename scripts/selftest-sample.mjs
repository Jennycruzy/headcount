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
  note: 'Self-test on the bundled sample: 100 closed requests, every request taken off its idea first. Written by npm run selftest-sample.',
  sample: read('app/sample/snapshot.json').fetched,
  n: result.n,
  cold: result.cold,
  keyword: { firstPick: result.keywordFirst, top3: result.keywordTop3, firstPickCount: result.keywordFirstCount, top3Count: result.keywordTop3Count },
  withLinks: result.withLinks,
  byWord: result.byWord,
  misses: result.misses.map((m) => ({ ...m, request: pub(m.request), truth: { ...m.truth, key: pub(m.truth.key) }, picked: m.picked && { ...m.picked, key: pub(m.picked.key) } })),
};
fs.writeFileSync(path.join(ROOT, 'evidence/selftest.json'), JSON.stringify(out, null, 1) + '\n');
console.log(`self-test n=${out.n} cold first ${out.cold.firstPick}% top3 ${out.cold.top3}% | keyword ${out.keyword.firstPick}% / ${out.keyword.top3}% | with links ${out.withLinks.firstPick}% | misses ${out.misses.length}`);

// README block, written from the same numbers.
const readme = path.join(ROOT, 'README.md');
const text = fs.readFileSync(readme, 'utf8');
const a = '<!-- selftest:start -->'; const b = '<!-- selftest:end -->';
if (text.includes(a) && text.includes(b)) {
  const block = [
    '| Search | First pick | Top 3 |', '|---|---|---|',
    `| Headcount | ${out.cold.firstPick}% | ${out.cold.top3}% |`,
    `| Keyword search | ${out.keyword.firstPick}% | ${out.keyword.top3}% |`,
    '',
    `${out.misses.length} misses, ${out.misses.filter((m) => m.inTop3).length} of them with the right idea in the top 3. With the team's other links kept (only the tested request hidden) the first pick is ${out.withLinks.firstPick}%; sister requests share titles, so that figure flatters the matcher.`,
  ].join('\n');
  fs.writeFileSync(readme, text.slice(0, text.indexOf(a) + a.length) + '\n' + block + '\n' + text.slice(text.indexOf(b)));
}
