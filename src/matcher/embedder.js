'use strict';
// bge-small-en-v1.5 (8-bit) running on onnxruntime-web's wasm backend, in one thread.
// The same code runs inside a Forge function and in node for the offline evidence run.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createTokenizer } = require('./tokenizer');

const QUERY_PREFIX = 'Represent this sentence for searching relevant passages: ';

/**
 * @param {{ vocab: string[], model: string, wasm: string, glue: string }} assets
 *   model and wasm are base64 strings, glue is the source of ort-wasm-simd-threaded.mjs
 */
async function createEmbedder(assets) {
  const tokenizer = createTokenizer(assets.vocab);
  const ort = await import('onnxruntime-web/wasm');
  ort.env.wasm.numThreads = 1;
  const gluePath = path.join(os.tmpdir(), 'headcount-ort-wasm-simd-threaded.mjs');
  if (!fs.existsSync(gluePath) || fs.statSync(gluePath).size !== Buffer.byteLength(assets.glue)) {
    fs.writeFileSync(gluePath, assets.glue);
  }
  ort.env.wasm.wasmPaths = { mjs: 'file://' + gluePath };
  ort.env.wasm.wasmBinary = Buffer.from(assets.wasm, 'base64');
  const session = await ort.InferenceSession.create(Buffer.from(assets.model, 'base64'));

  /**
   * Returns one unit-length Float32Array (384 numbers) per text.
   * The 8-bit model scales its activations per batch, so one text per run keeps each vector
   * independent of whatever else is embedded with it.
   */
  async function embed(texts, batch = 1) {
    const out = [];
    for (let b = 0; b < texts.length; b += batch) {
      const enc = texts.slice(b, b + batch).map((t) => tokenizer.encode(t));
      const n = enc.length;
      const L = Math.max(...enc.map((e) => e.length));
      const ids = new BigInt64Array(n * L);
      const mask = new BigInt64Array(n * L);
      const types = new BigInt64Array(n * L);
      enc.forEach((e, i) => e.forEach((id, j) => { ids[i * L + j] = BigInt(id); mask[i * L + j] = 1n; }));
      const result = await session.run({
        input_ids: new ort.Tensor('int64', ids, [n, L]),
        attention_mask: new ort.Tensor('int64', mask, [n, L]),
        token_type_ids: new ort.Tensor('int64', types, [n, L]),
      });
      const hidden = result[session.outputNames[0]];
      const D = hidden.dims[2];
      const data = hidden.data;
      for (let i = 0; i < n; i++) {
        const v = new Float32Array(D);
        let count = 0;
        for (let j = 0; j < L; j++) {
          if (!mask[i * L + j]) continue;
          count += 1;
          for (let k = 0; k < D; k++) v[k] += data[(i * L + j) * D + k];
        }
        let norm = 0;
        for (let k = 0; k < D; k++) { v[k] /= count; norm += v[k] * v[k]; }
        norm = Math.sqrt(norm) || 1;
        for (let k = 0; k < D; k++) v[k] /= norm;
        out.push(v);
      }
    }
    return out;
  }

  return { embed, encode: tokenizer.encode };
}

/** Text used when a request is the query: the model expects the search prefix on the query side. */
const queryText = (title, text) => QUERY_PREFIX + title + '. ' + String(text || '').slice(0, 300);

module.exports = { createEmbedder, queryText, QUERY_PREFIX };
