import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const strings = require('./strings.js');
const { createTokenizer } = require('../src/matcher/tokenizer.js');

const hasModel = fs.existsSync(new URL('../src/matcher/generated/vocab.js', import.meta.url));

describe.skipIf(!hasModel)('tokenizer parity with the Hugging Face tokenizer', () => {
  let ours; let theirs;
  beforeAll(async () => {
    ours = createTokenizer(require('../src/matcher/generated/vocab.js'));
    const { AutoTokenizer } = await import('@huggingface/transformers');
    theirs = await AutoTokenizer.from_pretrained('Xenova/bge-small-en-v1.5');
  });

  it('uses at least 50 test strings', () => { expect(strings.length).toBeGreaterThanOrEqual(50); });

  it('gives the same token ids on every test string', () => {
    const wrong = [];
    for (const s of strings) {
      const a = ours.encode(s);
      const b = Array.from(theirs.encode(s)).map(Number);
      if (a.join(',') !== b.join(',')) wrong.push({ s, a, b });
    }
    expect(wrong).toEqual([]);
  });
});
