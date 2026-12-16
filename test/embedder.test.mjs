import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const strings = require('./strings.js');

const hasModel = fs.existsSync(new URL('../src/matcher/generated/model.js', import.meta.url));
const cosine = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

describe.skipIf(!hasModel)('embedder parity with transformers.js on the native runtime (8-bit bge-small)', () => {
  let ours; let theirs;
  beforeAll(async () => {
    const { createEmbedder } = require('../src/matcher/embedder.js');
    ours = await createEmbedder(require('../src/matcher/generated'));
    const { pipeline } = await import('@huggingface/transformers');
    theirs = await pipeline('feature-extraction', 'Xenova/bge-small-en-v1.5', { dtype: 'q8' });
  });

  it('matches the native 8-bit runtime: mean cosine above 0.999, every text above 0.995', async () => {
    // The two runtimes round 8-bit activations differently, so single texts differ in the third decimal.
    const texts = strings.filter((s) => s.trim());
    const mine = await ours.embed(texts);
    const cos = [];
    for (let i = 0; i < texts.length; i++) {
      const ref = (await theirs(texts[i], { pooling: 'mean', normalize: true })).tolist()[0];
      cos.push(cosine(mine[i], ref));
    }
    const mean = cos.reduce((a, b) => a + b, 0) / cos.length;
    expect(texts.length).toBeGreaterThanOrEqual(50);
    expect(mean).toBeGreaterThan(0.999);
    expect(Math.min(...cos)).toBeGreaterThan(0.995);
    expect(mine[0].length).toBe(384);
  });

  it('returns unit-length vectors that do not depend on the other texts in the call', async () => {
    const texts = strings.slice(0, 7);
    const together = await ours.embed(texts);
    for (let i = 0; i < texts.length; i++) {
      const alone = (await ours.embed([texts[i]]))[0];
      expect(Math.abs(cosine(alone, alone) - 1)).toBeLessThan(1e-4);
      expect(cosine(alone, together[i])).toBeGreaterThan(0.99999);
    }
  });
});
