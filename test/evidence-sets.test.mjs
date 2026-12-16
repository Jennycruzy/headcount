import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = new URL('../evidence/sets/', import.meta.url).pathname;
const sets = fs.readdirSync(root);
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

describe('committed evidence sets', () => {
  it('has the four sets', () => { expect(sets.sort()).toEqual(['apache-spark', 'filed-2026', 'hard-300', 'ideas-1500']); });

  for (const name of sets) {
    describe(name, () => {
      const dir = path.join(root, name);
      const asks = read(path.join(dir, 'asks.json'));
      const ideas = read(path.join(dir, 'ideas.json'));
      const answers = read(path.join(dir, 'answers.json'));

      it('has answers that match their locked sha256', () => {
        expect(sha(fs.readFileSync(path.join(dir, 'answers.json')))).toBe(fs.readFileSync(path.join(dir, 'answers.sha256'), 'utf8').trim());
      });
      it('answers every request with an idea in the list or NONE', () => {
        const ids = new Set(ideas.map((i) => i.id));
        for (const a of asks) {
          const ans = typeof answers[a.id] === 'string' ? answers[a.id] : answers[a.id].answer;
          expect(ans === 'NONE' || ids.has(ans)).toBe(true);
        }
      });
      it('keeps only keys, titles and sha256 of texts (no description or comment text)', () => {
        for (const a of asks) expect(Object.keys(a).sort()).toEqual(['id', 'key', 'textSha256', 'title']);
        const allowed = new Set(['id', 'key', 'title', 'textSha256', 'linkedRequestTitles']);
        for (const i of ideas) for (const k of Object.keys(i)) expect(allowed.has(k)).toBe(true);
        for (const a of asks) expect(a.textSha256).toMatch(/^[0-9a-f]{64}$/);
      });
    });
  }
});
