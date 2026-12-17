// Compares three ways to make "likely" right more often. Each rule is a change on top of the current "likely"
// (a request that is not "very likely" and not "no match"). The rules are chosen on the tuning half; the held-out half
// is read once, to test the rule that was chosen, and never to pick one.
// Usage: node scripts/tune-likely.mjs
import { SET_NAMES, loadSet, loadTexts, makeEmbedFn, prepareSet, rankSet, matcher } from './lib/evidence-lib.mjs';

const embedFn = await makeEmbedFn(() => {});
const rows = [];
for (const name of SET_NAMES) {
  const set = loadSet(name);
  const { texts } = await loadTexts(set, { log: () => {} });
  const prep = await prepareSet(set, texts, embedFn);
  // The rules below are tried on top of the settings before the keyword rule existed.
  for (const r of rankSet(set, prep, { ...matcher.DEFAULTS, likelyNeedsKeyword: false })) rows.push(r);
}
const P = matcher.DEFAULTS;
const right = (r) => r.top[0] === r.answer;
const wordOf = (r, rule) => (r.confidence === 'likely' && !rule(r) ? 'check' : r.confidence);
function stats(rs, rule) {
  const w = rs.map((r) => wordOf(r, rule));
  const pick = (name) => rs.filter((r, i) => w[i] === name);
  const v = pick('very likely'); const l = pick('likely');
  return { likely: `${l.filter(right).length} of ${l.length}`, likelyPct: l.length ? Math.round((1000 * l.filter(right).length) / l.length) / 10 : null, veryLikely: `${v.filter(right).length} of ${v.length}`, coverage: Math.round((1000 * (v.length + l.length)) / rs.length) / 10 };
}
const tuning = rows.filter((r) => r.dev); const held = rows.filter((r) => !r.dev);
const keep = () => true;
// For each family, the setting is the one with the best coverage that keeps tuning-half "likely" at 90% or better and
// loses at most 4.5 points of coverage on the tuning half.
const families = [
  ['A. A higher top score for likely', [0.78, 0.80, 0.82, 0.84, 0.86].map((x) => [`top score >= ${x}`, (r) => r.topScore >= x])],
  ['B. The close-ideas gap applied to likely', [0.09, 0.10, 0.12, 0.14].map((x) => [`gap >= ${x} when the first two ideas are alike`, (r) => r.closeness < P.closeIdeas || r.margin >= x])],
  ['C. Keyword score must also put the same idea first', [['keyword agrees', (r) => r.keywordAgrees]]],
];
const base = stats(tuning, keep);
console.log('Current rule, tuning half:', base, ' held-out half:', stats(held, keep));
for (const [name, options] of families) {
  const ok = options.map(([label, rule]) => ({ label, rule, t: stats(tuning, rule) })).filter((o) => o.t.likelyPct >= 90 && base.coverage - o.t.coverage <= 4.5);
  console.log(`\n${name}`);
  for (const o of options.map(([label, rule]) => ({ label, t: stats(tuning, rule) }))) console.log(`  tuning  ${o.label}: likely ${o.t.likely} (${o.t.likelyPct}%), coverage ${o.t.coverage}`);
  if (!ok.length) { console.log('  no setting keeps tuning-half likely at 90% within 4.5 points of coverage, so none is tested on the held-out half'); continue; }
  const chosen = ok.sort((a, b) => b.t.coverage - a.t.coverage)[0];
  const h = stats(held, chosen.rule);
  console.log(`  chosen on tuning: ${chosen.label}; held-out half: likely ${h.likely} (${h.likelyPct}%), very likely ${h.veryLikely}, coverage ${h.coverage}`);
}
