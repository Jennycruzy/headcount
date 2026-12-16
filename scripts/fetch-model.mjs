// Downloads the 8-bit bge-small-en-v1.5 model and its vocabulary from Hugging Face, checks sha256,
// and writes the base64 modules the Forge bundle imports (src/matcher/generated/, not committed).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const BASE = 'https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/main';
const ORT = 'node_modules/onnxruntime-web/dist';
const FILES = {
  model: { url: `${BASE}/onnx/model_quantized.onnx`, file: '.cache/model/model_quantized.onnx', sha256: '6c9c6101a956d62dfb5e7190c538226c0c5bb9cb27b651234b6df063ee7dbfe4' },
  vocab: { url: `${BASE}/vocab.txt`, file: '.cache/model/vocab.txt', sha256: '07eced375cec144d27c900241f3e339478dec958f92fddbc551f295c992038a3' },
  wasm: { file: `${ORT}/ort-wasm-simd-threaded.wasm`, sha256: '71aef04959c5c1b6de461b6538e2058e306610034a85aad2742d0c7fd4533fe4' },
  glue: { file: `${ORT}/ort-wasm-simd-threaded.mjs`, sha256: '30dd851d9c00622940500f71ddd2ff8820c5cb65270816080175b958705385a8' },
};

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

async function download(spec) {
  if (fs.existsSync(spec.file) && sha(spec.file) === spec.sha256) return;
  fs.mkdirSync(path.dirname(spec.file), { recursive: true });
  const res = await fetch(spec.url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`${spec.url} -> ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(spec.file));
}

for (const [name, spec] of Object.entries(FILES)) {
  if (spec.url) await download(spec);
  const got = sha(spec.file);
  if (got !== spec.sha256) throw new Error(`${name}: sha256 ${got} does not match ${spec.sha256}`);
  console.log(`${name}: ok ${spec.sha256.slice(0, 12)}`);
}

const out = 'src/matcher/generated';
fs.mkdirSync(out, { recursive: true });
const write = (name, value) => fs.writeFileSync(path.join(out, name), 'module.exports = ' + JSON.stringify(value) + ';\n');
write('model.js', fs.readFileSync(FILES.model.file).toString('base64'));
write('wasm.js', fs.readFileSync(FILES.wasm.file).toString('base64'));
write('glue.js', fs.readFileSync(FILES.glue.file, 'utf8'));
write('vocab.js', fs.readFileSync(FILES.vocab.file, 'utf8').split('\n').filter((l, i, a) => i < a.length - 1 || l));
fs.writeFileSync(path.join(out, 'index.js'), "module.exports = { model: require('./model'), wasm: require('./wasm'), glue: require('./glue'), vocab: require('./vocab') };\n");
console.log('wrote', out);
