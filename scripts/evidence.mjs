// Runs the shipped matcher on the four public test sets and writes evidence/results.json and evidence/RESULTS.md.
// Texts come from the public trackers (cached in .cache, each checked against its committed sha256).
// Usage: npm run evidence [-- --seed <folder>]
import fs from 'node:fs';
import path from 'node:path';
import { SET_NAMES, loadSet, loadTexts, makeEmbedFn, prepareSet, rankSet, summarize, matcher, sha256, ROOT } from './lib/evidence-lib.mjs';

const seedFrom = process.argv.includes('--seed') ? process.argv[process.argv.indexOf('--seed') + 1] : null;
const file = (f) => sha256(fs.readFileSync(path.join(ROOT, f)));
const params = matcher.DEFAULTS;
const embedFn = await makeEmbedFn();

const results = {
  model: { name: 'bge-small-en-v1.5, 8-bit', onnxSha256: '6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4', vocabSha256: '07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3' },
  matcher: { params, calibrationSha256: file('src/matcher/calibration.json'), sourceSha256: sha256(['bm25.js', 'embedder.js', 'matcher.js', 'tokenizer.js'].map((f) => file(`src/matcher/${f}`)).join('')) },
  sets: {},
};

for (const name of SET_NAMES) {
  const set = loadSet(name);
  const { texts, total, verified, changed } = await loadTexts(set, { seedFrom });
  const prep = await prepareSet(set, texts, embedFn);
  const rows = rankSet(set, prep, params);
  const semanticRows = rankSet(set, prep, { ...params, keywordWeight: 0 });
  const all = summarize(rows);
  results.sets[name] = {
    about: set.meta.about,
    tracker: set.meta.tracker,
    inputs: {
      answersSha256: set.answersSha256,
      asksSha256: file(`evidence/sets/${name}/asks.json`),
      ideasSha256: file(`evidence/sets/${name}/ideas.json`),
    },
    ideas: set.ideas.length,
    texts: { total, verified, changedSinceTheSetWasMade: changed },
    all,
    semanticOnly: { firstPick: summarize(semanticRows).firstPick, top3: summarize(semanticRows).top3 },
    tuningHalf: summarize(rows.filter((r) => r.dev)),
    heldOutHalf: summarize(rows.filter((r) => !r.dev)),
    predictions: rows.map((r) => ({ ask: r.id, answer: r.answer, top3: r.top, confidence: r.confidence, score: Math.round(r.topScore * 1000) / 1000, margin: Math.round(r.margin * 1000) / 1000, keywordTop3: r.keywordTop })),
  };
  console.log(name, 'first pick', all.firstPick, 'top 3', all.top3, 'keyword', all.keywordFirstPick, 'texts verified', verified, '/', total);
}

fs.writeFileSync(path.join(ROOT, 'evidence/results.json'), JSON.stringify(results, null, 1) + '\n');

// ---- RESULTS.md ----
const pc = (x) => (x === null || x === undefined ? 'n/a' : `${x}%`);
const label = { 'hard-300': 'Hard set, 300 ideas', 'filed-2026': 'Requests filed in 2026, 300 ideas', 'ideas-1500': '1,500 ideas', 'apache-spark': 'Apache Spark, 1,500 issues' };
const L = [];
L.push('# Measured results', '', 'Produced by `npm run evidence` from the matcher code in `src/matcher/`, the same code the Forge app runs.', '');
L.push('## First pick and top 3', '');
L.push('| Set | Requests with an idea | First pick | Top 3 | Keyword search first pick | Keyword top 3 | Vectors only first pick |', '|---|---|---|---|---|---|---|');
for (const n of SET_NAMES) { const s = results.sets[n]; L.push(`| ${label[n]} | ${s.all.withIdea} | ${pc(s.all.firstPick)} | ${pc(s.all.top3)} | ${pc(s.all.keywordFirstPick)} | ${pc(s.all.keywordTop3)} | ${pc(s.semanticOnly.firstPick)} |`); }
L.push('', 'Keyword search is BM25 over idea titles only, the search a person has today.', '');
L.push('## How often each confidence word is right', '', 'A request counts as right when the first pick is the true idea, or, for a request with no idea in the list, when the matcher says "no match".', '');
L.push('| Set | Very likely | Likely | Check | No match |', '|---|---|---|---|---|');
const cell = (w) => (w.requests ? `${w.right} of ${w.requests} (${pc(w.precision)})` : 'none');
for (const n of SET_NAMES) { const b = results.sets[n].all.byConfidence; L.push(`| ${label[n]} | ${cell(b['very likely'])} | ${cell(b.likely)} | ${cell(b.check)} | ${cell(b['no match'])} |`); }
L.push('', '## Requests with no idea in the list', '', '| Set | Requests with no idea | Refused ("no match") | Requests with an idea refused by mistake |', '|---|---|---|---|');
for (const n of SET_NAMES) { const a = results.sets[n].all; if (a.withoutIdea) L.push(`| ${label[n]} | ${a.withoutIdea} | ${a.refusedCorrectly} | ${a.refusedWrongly} |`); }
L.push('', '## Tuning half and held-out half', '', `The keyword weight and the confidence lines were chosen on the tuning half only (requests whose first sha256 byte of "<set>/<request id>" is below 128). The held-out half was never used for tuning. Chosen values: keyword weight ${params.keywordWeight}, no-match floor ${params.floor}, gap for "likely" ${params.likelyMargin}, gap for "very likely" ${params.veryLikelyMargin}.`, '');
L.push('| Set | Tuning half first pick / top 3 | Held-out half first pick / top 3 |', '|---|---|---|');
for (const n of SET_NAMES) { const s = results.sets[n]; L.push(`| ${label[n]} | ${pc(s.tuningHalf.firstPick)} / ${pc(s.tuningHalf.top3)} (${s.tuningHalf.withIdea}) | ${pc(s.heldOutHalf.firstPick)} / ${pc(s.heldOutHalf.top3)} (${s.heldOutHalf.withIdea}) |`); }
L.push('', '## Inputs', '', '| Set | Tracker | Answers sha256 | Texts checked against their sha256 |', '|---|---|---|---|');
for (const n of SET_NAMES) { const s = results.sets[n]; L.push(`| ${label[n]} | ${s.tracker} | \`${s.inputs.answersSha256.slice(0, 16)}\` | ${s.texts.verified} of ${s.texts.total} |`); }
L.push('', `Model file sha256 \`${results.model.onnxSha256.slice(0, 16)}\`, matcher settings sha256 \`${results.matcher.calibrationSha256.slice(0, 16)}\`. Full inputs and every prediction are in \`results.json\`.`, '');
fs.writeFileSync(path.join(ROOT, 'evidence/RESULTS.md'), L.join('\n'));

// ---- README numbers block ----
const readme = path.join(ROOT, 'README.md');
if (fs.existsSync(readme)) {
  const t = fs.readFileSync(readme, 'utf8');
  const a = '<!-- numbers:start -->'; const b = '<!-- numbers:end -->';
  if (t.includes(a) && t.includes(b)) {
    const rows = ['| Test | Ideas | Requests with an idea | First pick | Top 3 | Keyword search first pick | Right when it says "very likely" |', '|---|---|---|---|---|---|---|'];
    for (const n of SET_NAMES) { const s = results.sets[n]; const v = s.all.byConfidence['very likely']; rows.push(`| ${label[n]} | ${s.ideas.toLocaleString('en-US')} | ${s.all.withIdea} | ${pc(s.all.firstPick)} | ${pc(s.all.top3)} | ${pc(s.all.keywordFirstPick)} | ${v.requests ? `${pc(v.precision)} (${v.right} of ${v.requests})` : 'none'} |`); }
    fs.writeFileSync(readme, t.slice(0, t.indexOf(a) + a.length) + '\n' + rows.join('\n') + '\n' + t.slice(t.indexOf(b)));
  }
}
