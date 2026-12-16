// Embeds the sample's idea titles and closed-request titles with the shipped embedder and stores them packed.
// Output: app/sample/vectors.json  { "<idea key>": { title, requests: [packed vectors] } }
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './lib/tracker.mjs';

const require = createRequire(import.meta.url);
const { createEmbedder } = require(path.join(ROOT, 'src/matcher/embedder.js'));
const { packVector } = require(path.join(ROOT, 'src/matcher/vectors.js'));

const snapshot = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/sample/snapshot.json'), 'utf8'));
const embedder = await createEmbedder(require(path.join(ROOT, 'src/matcher/generated')));
const out = {};
let done = 0;
for (const idea of snapshot.ideas) {
  const vecs = await embedder.embed([idea.title, ...idea.requests.map((r) => r.title)]);
  out[idea.key] = { title: packVector(vecs[0]), requests: vecs.slice(1).map(packVector) };
  done += 1;
  if (done % 25 === 0) console.log(done, '/', snapshot.ideas.length);
}
fs.writeFileSync(path.join(ROOT, 'app/sample/vectors.json'), JSON.stringify(out));
console.log('wrote app/sample/vectors.json', fs.statSync(path.join(ROOT, 'app/sample/vectors.json')).size, 'bytes');
