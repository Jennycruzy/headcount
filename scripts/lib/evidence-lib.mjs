// Shared by `npm run evidence` and the calibration script: loads the committed sets, gets their texts,
// embeds with the shipped embedder (cached), and ranks with the shipped matcher.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fetchDescriptions, normText, storedText, sha256, CACHE } from './tracker.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(new URL('../..', import.meta.url).pathname);
const matcher = require(path.join(ROOT, 'src/matcher/matcher.js'));
const { createEmbedder } = require(path.join(ROOT, 'src/matcher/embedder.js'));

export { matcher, sha256, ROOT };
export const SET_NAMES = ['hard-300', 'filed-2026', 'ideas-1500', 'apache-spark'];
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

/** A fixed half of each set's requests is used to tune the matcher; the other half is never looked at when tuning. */
export const isDev = (setName, askId) => parseInt(sha256(`${setName}/${askId}`).slice(0, 2), 16) < 128;

export function loadSet(name) {
  const dir = path.join(ROOT, 'evidence/sets', name);
  const answersFile = path.join(dir, 'answers.json');
  const expect = fs.readFileSync(path.join(dir, 'answers.sha256'), 'utf8').trim();
  const got = sha256(fs.readFileSync(answersFile));
  if (got !== expect) throw new Error(`${name}: answers.json does not match answers.sha256`);
  const meta = readJson(path.join(dir, 'set.json'));
  return { name, dir, meta, asks: readJson(path.join(dir, 'asks.json')), ideas: readJson(path.join(dir, 'ideas.json')), answers: readJson(answersFile), answersSha256: expect };
}

const answerOf = (a) => (typeof a === 'string' ? a : a.answer);

/** Fills set.texts: { 'ask:A1': text, 'idea:I5': text } for every text whose sha256 matches the committed one. */
export async function loadTexts(set, { seedFrom = null, log = console.log } = {}) {
  const file = path.join(CACHE, 'texts', `${set.name}.json`);
  const cache = fs.existsSync(file) ? readJson(file) : {};
  const wanted = [
    ...set.asks.map((a) => ({ id: `ask:${a.id}`, key: a.key, sha: a.textSha256 })),
    ...set.ideas.filter((i) => i.textSha256).map((i) => ({ id: `idea:${i.id}`, key: i.key, sha: i.textSha256 })),
  ];
  const ok = (w, t) => t !== undefined && sha256(t) === w.sha;
  let missing = wanted.filter((w) => !ok(w, cache[w.id]));
  if (seedFrom && missing.length) {
    const dirMap = { 'hard-300': 'closedset', 'filed-2026': 'closedset26', 'ideas-1500': 'bigset', 'apache-spark': 'apache' };
    const base = path.join(seedFrom, dirMap[set.name]);
    const asks = readJson(path.join(base, 'asks.json'));
    for (const a of asks) { const t = storedText(a.text); if (ok({ sha: set.asks.find((x) => x.id === a.ask).textSha256 }, t)) cache[`ask:${a.ask}`] = t; }
    const richFile = path.join(base, 'ideas_rich.json');
    if (fs.existsSync(richFile)) {
      const rich = readJson(richFile);
      for (const i of set.ideas) if (i.textSha256 && rich[i.id]) { const t = storedText(rich[i.id].desc); if (sha256(t) === i.textSha256) cache[`idea:${i.id}`] = t; }
    }
    missing = wanted.filter((w) => !ok(w, cache[w.id]));
  }
  const fetchable = missing.filter((w) => w.key);
  if (fetchable.length) {
    log(`fetching ${fetchable.length} texts from ${set.meta.tracker}`);
    const live = await fetchDescriptions(set.meta.tracker, fetchable.map((w) => w.key));
    for (const w of fetchable) if (live[w.key] !== undefined) cache[w.id] = live[w.key];
    missing = wanted.filter((w) => !ok(w, cache[w.id]));
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cache));
  const texts = {};
  for (const w of wanted) if (ok(w, cache[w.id])) texts[w.id] = cache[w.id];
  return { texts, total: wanted.length, verified: wanted.length - missing.length, changed: missing.length };
}

// ---- embeddings with an on-disk cache keyed by the sha256 of the text ----
const vecFile = path.join(CACHE, 'vectors.json');
let vecCache = null;
const b64 = (v) => Buffer.from(v.buffer, v.byteOffset, v.byteLength).toString('base64');
const unb64 = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); };

export async function makeEmbedFn(log = console.log) {
  if (!vecCache) vecCache = fs.existsSync(vecFile) ? readJson(vecFile) : {};
  let embedder = null;
  return async function embedFn(texts) {
    const out = new Array(texts.length);
    const todo = [];
    texts.forEach((t, i) => { const k = sha256(t); if (vecCache[k]) out[i] = unb64(vecCache[k]); else todo.push([i, t, k]); });
    if (todo.length) {
      if (!embedder) embedder = await createEmbedder(require(path.join(ROOT, 'src/matcher/generated')));
      log(`embedding ${todo.length} texts`);
      const uniq = [...new Map(todo.map(([, t, k]) => [k, t])).entries()];
      const t0 = Date.now();
      for (let s = 0; s < uniq.length; s += 200) {
        const chunk = uniq.slice(s, s + 200);
        const vecs = await embedder.embed(chunk.map((x) => x[1]));
        chunk.forEach(([k], j) => { vecCache[k] = b64(vecs[j]); });
        fs.writeFileSync(vecFile, JSON.stringify(vecCache));
        log(`  ${Math.min(s + 200, uniq.length)}/${uniq.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
      }
      for (const [i, , k] of todo) out[i] = unb64(vecCache[k]);
    }
    return out;
  };
}

/** Embeds everything a set needs and returns what the ranking step uses. */
export async function prepareSet(set, texts, embedFn) {
  const ideas = set.ideas.map((i) => ({
    id: i.id, key: i.key || i.id, title: i.title,
    description: texts[`idea:${i.id}`] || '',
    linkedRequestTitles: i.linkedRequestTitles || [],
  }));
  const docs = await matcher.embedIdeas(ideas, null, embedFn);
  const index = matcher.createIndex(docs);
  const requests = set.asks.map((a) => ({ id: a.id, title: a.title, text: texts[`ask:${a.id}`] || '' }));
  const qVecs = await embedFn(requests.map((r) => matcher.requestEmbeddingText(r)));
  return { index, requests, qVecs, ideas };
}

/** Ranks one set with the given parameters. Returns one row per request. */
export function rankSet(set, prep, params, top = 3) {
  const rows = [];
  prep.requests.forEach((r, i) => {
    const res = matcher.matchRequest(prep.index, r, prep.qVecs[i], { params, top });
    const answer = answerOf(set.answers[r.id]);
    const kw = matcher.keywordRank(set.ideas.map((x) => x.title), `${r.title} ${r.text.slice(0, 200)}`);
    rows.push({
      id: r.id, answer,
      top: res.matches.map((m) => m.id), topScore: res.matches[0].score, margin: res.margin, standout: res.standout, closeness: res.closeness, keywordAgrees: res.keywordAgrees, confidence: res.confidence,
      keywordTop: kw.slice(0, 3).map((x) => set.ideas[x].id),
      dev: isDev(set.name, r.id),
    });
  });
  return rows;
}

/** Accuracy numbers for a list of rows. */
export function summarize(rows) {
  const ans = rows.filter((r) => r.answer !== 'NONE');
  const none = rows.filter((r) => r.answer === 'NONE');
  const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
  const first = ans.filter((r) => r.top[0] === r.answer).length;
  const top3 = ans.filter((r) => r.top.includes(r.answer)).length;
  const kw1 = ans.filter((r) => r.keywordTop[0] === r.answer).length;
  const kw3 = ans.filter((r) => r.keywordTop.includes(r.answer)).length;
  const words = {};
  for (const w of ['very likely', 'likely', 'check', 'no match']) {
    const g = rows.filter((r) => r.confidence === w);
    const right = w === 'no match' ? g.filter((r) => r.answer === 'NONE').length : g.filter((r) => r.top[0] === r.answer).length;
    words[w] = { requests: g.length, right, precision: pct(right, g.length) };
  }
  return {
    requests: rows.length, withIdea: ans.length, withoutIdea: none.length,
    firstPick: pct(first, ans.length), top3: pct(top3, ans.length), firstPickCount: first, top3Count: top3,
    keywordFirstPick: pct(kw1, ans.length), keywordTop3: pct(kw3, ans.length),
    refusedCorrectly: none.filter((r) => r.confidence === 'no match').length,
    refusedWrongly: ans.filter((r) => r.confidence === 'no match').length,
    rightPicks: first,
    rightPicksRefused: ans.filter((r) => r.confidence === 'no match' && r.top[0] === r.answer).length,
    byConfidence: words,
  };
}
