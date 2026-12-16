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
const NEUTRAL = { floor: -1, standoutFloor: -1, likelyMargin: 9, likelyScore: 9, veryLikelyMargin: 9, veryLikelyScore: 9 };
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
  .map((r) => ({ score: r.topScore, margin: r.margin, standout: r.standout, closeness: r.closeness, ok: r.top[0] === r.answer, none: r.answer === 'NONE' }));
const rightPicks = pooled.filter((r) => !r.none && r.ok).length;
const nones = pooled.filter((r) => r.none).length;
const q = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const frange = (from, to, step) => { const o = []; for (let x = from; x <= to + 1e-9; x += step) o.push(q(x)); return o; };

// 1. "no match": a low top score, or a first idea that does not stand out from the next four.
//    Most requests with no idea refused, while losing at most 10% of the right first picks.
const MAX_LOSS = 0.10;
let refusal = null;
for (const floor of frange(0.6, 0.76, 0.01)) {
  for (const standoutFloor of frange(0, 0.08, 0.002)) {
    const refused = pooled.filter((r) => r.score < floor || r.standout < standoutFloor);
    const gain = refused.filter((r) => r.none).length;
    const loss = refused.filter((r) => !r.none && r.ok).length;
    if (loss / rightPicks > MAX_LOSS + 1e-9) continue;
    const better = !refusal || gain > refusal.gain || (gain === refusal.gain && loss < refusal.loss);
    if (better) refusal = { floor, standoutFloor, gain, loss };
  }
}
const kept = pooled.filter((r) => !(r.score < refusal.floor || r.standout < refusal.standoutFloor));

// 2. Words, on the requests that are not refused. Each word needs a gap AND a top score.
//    Target 95% right for "very likely" and 85% for "likely" (the likely group does not include the very likely
//    ones); two points of safety are added on the tuning half. Among the pairs of rules that pass, the pair that
//    labels the most requests wins.
const SAFETY = 0.02;
const MARGINS = frange(0, 0.16, 0.005);
const SCORES = frange(0.6, 0.95, 0.01);
let words = null;
for (const vm of MARGINS) {
  for (const vs of SCORES) {
    const veryGroup = kept.filter((r) => r.margin >= vm && r.score >= vs);
    const veryRight = veryGroup.filter((r) => r.ok).length;
    if (veryGroup.length < 15 || veryRight / veryGroup.length < 0.95 + SAFETY - 1e-9) continue;
    const rest = kept.filter((r) => !(r.margin >= vm && r.score >= vs));
    for (const lm of MARGINS) {
      for (const ls of SCORES) {
        const g = rest.filter((r) => r.margin >= lm && r.score >= ls);
        const right = g.filter((r) => r.ok).length;
        if (g.length < 10 || right / g.length < 0.85 + SAFETY - 1e-9) continue;
        const total = veryGroup.length + g.length;
        if (!words || total > words.total || (total === words.total && lm + ls < words.likely.margin + words.likely.score)) {
          words = { total, very: { margin: vm, score: vs, n: veryGroup.length, right: veryRight }, likely: { margin: lm, score: ls, n: g.length, right } };
        }
      }
    }
  }
}
if (!words) throw new Error('no pair of rules reaches the targets');
const { very, likely } = words;

// 3. Close sister ideas. When the first two ideas are alike on their own (title against title), the first is easy to mix
//    up with the second, so "very likely" may need a wider gap there. Tuning half only. The close line is the one where
//    the requests above it are least often right compared with those below it (at least 15 on each side), among requests
//    that nearly reach "very likely" (top score 0.8, gap 0.04). The extra gap is the smallest one at which those close
//    requests are all right on the tuning half (at least 8 of them).
const nearly = kept.filter((r) => r.score >= 0.8 && r.margin >= 0.04);
const precisionOf = (g) => (g.length ? g.filter((r) => r.ok).length / g.length : 1);
let closeLine = null;
for (const t of frange(0.6, 0.8, 0.02)) {
  const above = nearly.filter((r) => r.closeness >= t);
  const below = nearly.filter((r) => r.closeness < t);
  if (above.length < 15 || below.length < 15) continue;
  const drop = precisionOf(below) - precisionOf(above);
  if (!closeLine || drop > closeLine.drop + 1e-9) closeLine = { line: t, drop, above: above.length, aboveRight: above.filter((r) => r.ok).length, below: below.length, belowRight: below.filter((r) => r.ok).length };
}
let closeMargin = null;
if (closeLine) {
  const close = nearly.filter((r) => r.closeness >= closeLine.line);
  for (const m of frange(0.04, 0.2, 0.01)) {
    const g = close.filter((r) => r.margin >= m);
    if (g.length >= 8 && g.every((r) => r.ok)) { closeMargin = { margin: Math.max(m, very.margin), n: g.length }; break; }
  }
}

const params = {
  keywordWeight: best.keywordWeight,
  floor: refusal.floor,
  standoutFloor: refusal.standoutFloor,
  likelyMargin: likely.margin,
  likelyScore: likely.score,
  veryLikelyMargin: very.margin,
  veryLikelyScore: very.score,
  closeIdeas: closeLine && closeMargin ? closeLine.line : 2,
  veryLikelyCloseMargin: closeLine && closeMargin ? closeMargin.margin : very.margin,
};
const out = {
  params,
  tuning: {
    how: 'Each request in each set falls in the tuning half or the held-out half by the first byte of sha256("<set>/<request id>"): below 128 is tuning. Only tuning requests were used here.',
    tuningRequests: pooled.length,
    keywordWeightGrid: grid,
    atTheChosenSettings: {
      noIdeaRequests: nones,
      refusedWithNoIdea: pooled.filter((r) => r.none && (r.score < refusal.floor || r.standout < refusal.standoutFloor)).length,
      rightFirstPicks: rightPicks,
      rightFirstPicksRefused: refusal.loss,
      veryLikely: { requests: very.n, right: very.right },
      likelyOnly: { requests: likely.n, right: likely.right },
      closeIdeas: closeLine && closeMargin ? { line: closeLine.line, aboveRequests: closeLine.above, aboveRight: closeLine.aboveRight, belowRequests: closeLine.below, belowRight: closeLine.belowRight, extraGapAt: closeMargin.margin, closeRequestsAtThatGap: closeMargin.n } : null,
    },
    rules: {
      keywordWeight: 'highest sum of first pick and top 3 on the tuning half, averaged over the four sets',
      noMatch: 'top score under the floor, or standout (first idea minus the mean of ideas 2 to 5) under the standout floor; chosen to refuse the most requests with no idea while losing at most 10% of the right first picks',
      veryLikely: 'gap and top score both at or above their lines; at least 97% right on the tuning half over at least 15 requests',
      closeIdeas: 'when the first two ideas are alike (title against title, at or above the close line), very likely needs the wider gap; the line and the gap come from the tuning half only, from requests that nearly reach very likely',
      likely: 'same, among the requests that are not very likely: at least 87% right over at least 10 requests; the pair of rules that labels the most requests wins',
    },
  },
};
fs.writeFileSync(path.join(ROOT, 'src/matcher/calibration.json'), JSON.stringify(out, null, 2) + '\n');
console.log('wrote calibration', JSON.stringify(params), JSON.stringify(out.tuning.atTheChosenSettings));
