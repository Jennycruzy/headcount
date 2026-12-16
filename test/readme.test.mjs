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
    for (const k of ['replay', 'keyword', 'cold', 'keywordCold']) {
      expect(part).toContain(`${selftest[k].firstPick}%`);
      expect(part).toContain(`${selftest[k].top3}%`);
    }
    expect(part).toContain(`${selftest.misses.length} misses`);
    expect(readme).toContain('npm run selftest-sample');
  });

  it('lists every Rovo action and every permission the manifest declares, and gives the 65% only from the self-test', async () => {
    const yaml = (await import('node:module')).createRequire(import.meta.url)('yaml');
    const manifest = yaml.parse(read('manifest.yml'));
    for (const a of manifest.modules.action) expect(readme).toContain(`\`${a.key}\``);
    for (const scope of manifest.permissions.scopes) expect(readme).toContain(`\`${scope}\``);
    const table = readme.split('## Why it only works on Atlassian')[1].split('## How it works')[0];
    expect(table).toContain(`First pick ${selftest.replay.firstPick}% against ${selftest.keyword.firstPick}%`);
    expect(table).toContain(`${manifest.modules.action.length === 7 ? 'Seven' : 'WRONG'} Forge actions`);
  });
});
