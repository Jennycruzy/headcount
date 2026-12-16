import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const results = JSON.parse(read('evidence/results.json'));
const readme = read('README.md');

const selftest = JSON.parse(read('evidence/selftest.json'));

describe('README', () => {
  const block = readme.split('<!-- numbers:start -->')[1].split('<!-- numbers:end -->')[0];
  const rows = block.split('\n').filter((l) => l.startsWith('|')).slice(2);

  it('shows one row per test set, from evidence/results.json', () => {
    expect(rows).toHaveLength(Object.keys(results.sets).length);
  });

  it('carries the same first pick, top 3, keyword and very-likely numbers as the results file', () => {
    const sets = Object.values(results.sets);
    rows.forEach((row, i) => {
      const s = sets[i].all;
      expect(row).toContain(`${s.firstPick}%`);
      expect(row).toContain(`${s.top3}%`);
      expect(row).toContain(`${s.keywordFirstPick}%`);
      const v = s.byConfidence['very likely'];
      expect(row).toContain(`${v.precision}% (${v.right} of ${v.requests})`);
    });
  });

  it('shows the hard number next to the strong one', () => {
    expect(block).toContain('First pick');
    expect(block).toContain('very likely');
  });

  it('does not read as unfinished', () => {
    expect(readme).not.toMatch(/\b(todo|coming soon|not yet|planned|wip|stretch goal)\b/i);
  });

  it('names the commands that reproduce the numbers', () => {
    for (const c of ['npm test', 'npm run fetch-model', 'npm run evidence', 'npm run selftest-sample']) expect(readme).toContain(c);
  });

  it('carries the self-test numbers from evidence/selftest.json, and only those', () => {
    const part = readme.split('<!-- selftest:start -->')[1].split('<!-- selftest:end -->')[0];
    expect(part).toContain(`${selftest.cold.firstPick}%`);
    expect(part).toContain(`${selftest.cold.top3}%`);
    expect(part).toContain(`${selftest.keyword.firstPick}%`);
    expect(part).toContain(`${selftest.keyword.top3}%`);
    expect(part).toContain(`${selftest.misses.length} misses`);
    expect(readme).toContain('npm run selftest-sample');
  });
});
