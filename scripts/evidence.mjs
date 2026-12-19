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

const TRADEOFF = [
  { label: 'Refuse when the top score is under 0.70', params: { floor: 0.70, standoutFloor: -1 } },
  { label: 'Refuse when the top score is under 0.75', params: { floor: 0.75, standoutFloor: -1 } },
  { label: 'First idea must lead the next four by 0.028', params: { floor: params.floor, standoutFloor: 0.028 } },
  { label: `Chosen: top score at least ${params.floor}, lead of at least ${params.standoutFloor}`, params: { floor: params.floor, standoutFloor: params.standoutFloor }, chosen: true },
  { label: 'First idea must lead the next four by 0.044', params: { floor: params.floor, standoutFloor: 0.044 } },
  { label: 'First idea must lead the next four by 0.052', params: { floor: params.floor, standoutFloor: 0.052 } },
];
const tradeoff = TRADEOFF.map((t) => ({ label: t.label, chosen: !!t.chosen, params: t.params, tuning: { noIdea: 0, refused: 0, right: 0, rightRefused: 0 }, heldOut: { noIdea: 0, refused: 0, right: 0, rightRefused: 0 } }));

const allRows = { tuning: [], heldOut: [] };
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
  TRADEOFF.forEach((t, i) => {
    const r = rankSet(set, prep, { ...params, ...t.params });
    for (const [half, dev] of [['tuning', true], ['heldOut', false]]) {
      const x = summarize(r.filter((row) => row.dev === dev));
      const o = tradeoff[i][half];
      o.noIdea += x.withoutIdea; o.refused += x.refusedCorrectly; o.right += x.rightPicks; o.rightRefused += x.rightPicksRefused;
    }
  });
  allRows.tuning.push(...rows.filter((r) => r.dev)); allRows.heldOut.push(...rows.filter((r) => !r.dev));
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

results.noMatchTradeoff = tradeoff;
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
L.push('', '## Each word on the tuning half and the checking half', '', 'All four sets together. Right means the first pick is the true idea, or "no match" for a request with no idea.', '');
L.push('| Half | Very likely | Likely | Check | No match |', '|---|---|---|---|---|');
for (const [h, t] of [['tuning', 'Tuning half'], ['heldOut', 'Checking half']]) { const b = summarize(allRows[h]).byConfidence; L.push(`| ${t} | ${cell(b['very likely'])} | ${cell(b.likely)} | ${cell(b.check)} | ${cell(b['no match'])} |`); }
L.push('', '## What the "no match" rule costs', '', 'Requests with no idea that the matcher refuses, against right first picks it refuses by mistake. All four sets together; the line was chosen on the tuning half only. The checking half is the other half of the requests, kept away from every choice.', '');
L.push('| Rule | Tuning half: refused with no idea | Tuning half: right picks refused | Checking half: refused with no idea | Checking half: right picks refused |', '|---|---|---|---|---|');
const tcell = (a, b) => `${a} of ${b} (${b ? Math.round((1000 * a) / b) / 10 : 0}%)`;
for (const t of tradeoff) L.push(`| ${t.label} | ${tcell(t.tuning.refused, t.tuning.noIdea)} | ${tcell(t.tuning.rightRefused, t.tuning.right)} | ${tcell(t.heldOut.refused, t.heldOut.noIdea)} | ${tcell(t.heldOut.rightRefused, t.heldOut.right)} |`);
L.push('', '## Tuning half and checking half', '', `The keyword weight and the confidence lines were chosen on the tuning half only (requests whose first sha256 byte of "<set>/<request id>" is below 128). The checking half was never used for tuning. Chosen values: keyword weight ${params.keywordWeight}. "No match" when the top score is under ${params.floor} or the first idea stands out from the next four by less than ${params.standoutFloor}. "Very likely" needs a gap of at least ${params.veryLikelyMargin} and a top score of at least ${params.veryLikelyScore}. "Likely" needs a gap of at least ${params.likelyMargin}, a top score of at least ${params.likelyScore}, and the keyword score alone must also put the same idea first.`, '');
L.push('| Set | Tuning half first pick / top 3 | Checking half first pick / top 3 |', '|---|---|---|');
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
