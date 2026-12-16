// Chooses the keyword weight and the confidence lines from the tuning half of each set only.
// The other half of each request is never read here. Writes src/matcher/calibration.json.
import fs from 'node:fs';
import path from 'node:path';
import { SET_NAMES, loadSet, loadTexts, makeEmbedFn, prepareSet, rankSet, summarize, ROOT } from './lib/evidence-lib.mjs';

const seedFrom = process.argv.includes('--seed') ? process.argv[process.argv.indexOf('--seed') + 1] : null;
const embedFn = await makeEmbedFn();
const sets = [];
for (const name of SET_NAMES) {
  const set = loadSet(name);
  const { texts, changed } = await loadTexts(set, { seedFrom });
  console.log(name, 'texts changed since the set was made:', changed);
  sets.push({ set, prep: await prepareSet(set, texts, embedFn) });
}

const GRID = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1.0];
const NEUTRAL = { floor: -1, likelyMargin: 9, veryLikelyMargin: 9 };
const grid = [];
for (const w of GRID) {
  const per = sets.map(({ set, prep }) => summarize(rankSet(set, prep, { ...NEUTRAL, keywordWeight: w }).filter((r) => r.dev)));
  const mean = (k) => per.reduce((a, s) => a + s[k], 0) / per.length;
  grid.push({ keywordWeight: w, firstPick: +mean('firstPick').toFixed(2), top3: +mean('top3').toFixed(2) });
}
// Best average of first pick and top 3; on a tie the smaller keyword weight.
const value = (g) => g.firstPick + g.top3;
const best = grid.reduce((a, b) => (value(b) > value(a) + 1e-9 ? b : a));
console.log('tuning grid (tuning half only):', JSON.stringify(grid));
console.log('chosen keyword weight', best.keywordWeight);

const pooled = sets.flatMap(({ set, prep }) => rankSet(set, prep, { ...NEUTRAL, keywordWeight: best.keywordWeight }).filter((r) => r.dev))
  .map((r) => ({ score: r.topScore, margin: r.margin, ok: r.top[0] === r.answer, none: r.answer === 'NONE' }));

// Floor: refusing a request that has no idea gains 1, refusing a correct pick loses 1.
const byScore = [...pooled].sort((a, b) => a.score - b.score);
let bestGain = 0; let floor = byScore[0].score - 0.001; let gain = 0;
for (const r of byScore) {
  gain += r.none ? 1 : r.ok ? -1 : 0;
  if (gain > bestGain) { bestGain = gain; floor = r.score; }
}
floor += 1e-3;

// Gaps: among requests the matcher does not refuse, the lowest gap where everything above it is precise enough.
const kept = pooled.filter((r) => r.score >= floor).sort((a, b) => b.margin - a.margin);
function gapFor(minPrecision, minSupport) {
  let right = 0; let found = null;
  kept.forEach((r, i) => {
    if (r.ok) right += 1;
    if (i + 1 >= minSupport && right / (i + 1) >= minPrecision) found = r.margin;
  });
  if (found === null) throw new Error(`no gap reaches ${minPrecision} precision over ${minSupport} requests`);
  return found;
}
const veryLikelyMargin = gapFor(0.95, 15);
const likelyMargin = Math.min(gapFor(0.8, 25), veryLikelyMargin);
const round = (x) => Math.round(x * 1000) / 1000;
const params = { keywordWeight: best.keywordWeight, floor: round(floor), likelyMargin: round(likelyMargin), veryLikelyMargin: round(veryLikelyMargin) };
const out = {
  params,
  tuning: {
    how: 'Each request in each set falls in the tuning half or the held-out half by the first byte of sha256("<set>/<request id>"): below 128 is tuning. Only tuning requests were used here.',
    tuningRequests: pooled.length,
    keywordWeightGrid: grid,
    rules: {
      keywordWeight: 'highest sum of first pick and top 3 on the tuning half, averaged over the four sets',
      floor: 'top score that refuses the most requests with no idea per correct pick it also refuses',
      veryLikelyMargin: 'lowest gap between first and second idea where everything at or above it is at least 95% right over at least 15 requests',
      likelyMargin: 'same at 80% over at least 25 requests',
    },
  },
};
fs.writeFileSync(path.join(ROOT, 'src/matcher/calibration.json'), JSON.stringify(out, null, 2) + '\n');
console.log('wrote calibration', JSON.stringify(params));
