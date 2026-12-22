import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require_ = createRequire(import.meta.url);
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const json = (p) => JSON.parse(read(p));
const { scoreNote, fitWidth, personLabel } = await import('../static/headcount-ui/src/logic.ts');
const UI = 'static/headcount-ui/src/';
// What a person reads: the text of the screens without the names the code uses for its fields.
const screens = fs.readdirSync(new URL(`../${UI}`, import.meta.url)).filter((f) => f.endsWith('.tsx')).map((f) => [f, read(UI + f).replace(/\b\w+\.(cold|keywordCold|heldOut)\b/g, '')]);

describe('plain words', () => {
  it.each([...screens, ...['README.md', 'JUDGES.md', 'ARCHITECTURE.md', 'evidence/RESULTS.md'].map((f) => [f, read(f)])])('%s has no tester\'s shorthand', (_, text) => {
    expect(text).not.toMatch(/\bcold\b|held-out half|standout line/i);
  });
  it('people without a known name are numbered, never shown as a code', () => {
    expect(personLabel(null, 3, true)).toBe('Public user 3');
    expect(personLabel(undefined, 3, false)).toBe('Jira user 3');
    expect(personLabel('Ana', 3, false)).toBe('Ana');
  });
  it('a match score fills its bar and never overflows it', () => {
    expect([fitWidth(1.3, 0.3), fitWidth(0.65, 0.3), fitWidth(-1, 0.3), fitWidth(9, 0.3)]).toEqual([100, 50, 0, 100]);
  });
  it('the note beside a match score gives the top of the scale the matcher uses', () => {
    const w = json('src/matcher/calibration.json').params.keywordWeight;
    expect(scoreNote(w)).toContain(`from 0 to ${1 + w}`);
    for (const r of json('evidence/selftest.json').queue.rows.concat(json('evidence/selftest.json').rows)) if (r.score) expect(r.score).toBeLessThanOrEqual(1 + w);
  });
});

describe('what "very likely" claims', () => {
  const st = json('evidence/selftest.json');
  it('the README gives the replay of every closed request and the queue cards next to the 100, misses included', () => {
    const v = st.every.byWord['very likely']; const q = st.queue.byWord['very likely'];
    expect(v.n - v.right).toBe(st.every.veryLikelyMisses.length);
    expect(q.right).toBe(st.queue.rows.filter((r) => r.word === 'very likely' && r.place === 1).length);
    const readme = read('README.md');
    expect(readme).toContain(`"very likely" was right ${v.right} of ${v.n} times`);
    expect(readme).toContain(`"very likely" was right ${q.right} of ${q.n} times`);
    expect(read('JUDGES.md')).toContain(`on all ${st.every.n} closed requests of the sample, "very likely" was right ${v.right} of ${v.n} times`);
  });
  it('the replay covers every closed request the sample adds', () => {
    const { prepareSample } = require_('../src/sample.js');
    const { snapshot } = prepareSample(json('app/sample/snapshot.json'), json('app/sample/vectors.json'));
    expect(st.every.n).toBe(new Set(snapshot.ideas.flatMap((i) => i.requests.map((r) => r.key))).size);
  });
});

describe('the links of the four tests', () => {
  it('open the requests of that test, not the front page of the tracker', () => {
    expect(read('scripts/build-ui-data.mjs')).toContain('/issues/?jql=');
    expect(read(`${UI}HowWeKnow.tsx`)).toContain('href={s.source.url}');
    for (const name of Object.keys(json('evidence/results.json').sets)) expect(json(`evidence/sets/${name}/asks.json`).filter((a) => a.key).length).toBeGreaterThanOrEqual(30);
  });
});
