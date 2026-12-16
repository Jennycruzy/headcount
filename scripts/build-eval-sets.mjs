// Builds evidence/sets/* from a local folder holding the four matching test sets.
// Output keeps only keys, titles, answer keys and sha256 of the texts; the texts themselves
// are fetched from the public trackers by `npm run evidence`.
// Usage: node scripts/build-eval-sets.mjs <folder-with-sets>
import fs from 'node:fs';
import path from 'node:path';
import { cachedSearch, fetchDescriptions, normText, storedText, sha256, TRACKERS, CACHE } from './lib/tracker.mjs';

const src = process.argv[2];
if (!src) { console.error('usage: node scripts/build-eval-sets.mjs <folder>'); process.exit(1); }
const out = path.resolve('evidence/sets');
const JAC = TRACKERS['jira.atlassian.com'];

const SETS = {
  closedset: { name: 'hard-300', tracker: 'jira.atlassian.com', about: '300 open Jira Cloud ideas, 60 closed requests whose idea is in the list.' },
  closedset26: { name: 'filed-2026', tracker: 'jira.atlassian.com', about: '300 open ideas, 30 requests filed in 2026 (after any model was trained).' },
  bigset: { name: 'ideas-1500', tracker: 'jira.atlassian.com', about: '1,500 most-voted open ideas, 90 requests (60 with a matching idea, 30 with none).' },
  apache: { name: 'apache-spark', tracker: 'issues.apache.org', about: '1,500 Apache Spark issues, 90 duplicate reports (60 with a matching issue, 30 with none).' },
};

const answerOf = (a) => (typeof a === 'string' ? a : a.answer);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const progressFile = path.join(CACHE, 'resolve-progress.json');
fs.mkdirSync(CACHE, { recursive: true });
const memo = fs.existsSync(progressFile) ? readJson(progressFile) : {};
const save = () => fs.writeFileSync(progressFile, JSON.stringify(memo));

// Find the key of a public issue from its title and the first 400 characters of its text.
async function resolveKey(title, text) {
  const id = sha256(title + '\u0000' + text);
  if (id in memo) return memo[id];
  const clean = title.replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const queries = [`summary ~ "\\"${clean}\\""`, `summary ~ "${clean.split(' ').slice(0, 8).join(' ')}"`];
  let found = null;
  for (const jql of queries) {
    try {
      const body = await cachedSearch(JAC, jql, 'summary,description', 50);
      const same = (body.issues || [])
        .filter((i) => i.fields.summary.trim() === title.trim() || normText(i.fields.summary) === normText(title))
        .filter((i) => normText(i.fields.description) === text)
        .map((i) => i.key);
      same.sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1]));
      found = same[0] || null;
    } catch (e) { found = null; }
    if (found) break;
  }
  memo[id] = found; save();
  return found;
}

const stats = {};
for (const [dir, meta] of Object.entries(SETS)) {
  const base = path.join(src, dir);
  const asks = readJson(path.join(base, 'asks.json'));
  const answersRaw = readJson(path.join(base, 'answers.json'));
  const expect = fs.readFileSync(path.join(base, 'answers.sha256'), 'utf8').trim();
  const got = sha256(fs.readFileSync(path.join(base, 'answers.json')));
  if (expect !== got) throw new Error(`${dir}: answers.json does not match answers.sha256`);

  const ideaLines = fs.readFileSync(path.join(base, 'ideas.txt'), 'utf8').trim().split('\n').map((l) => { const i = l.indexOf(': '); return [l.slice(0, i), l.slice(i + 2)]; });
  const rich = dir === 'bigset' ? readJson(path.join(base, 'ideas_rich.json')) : null;

  const askKeyFromAnswer = (id) => (typeof answersRaw[id] === 'object' ? answersRaw[id].key : undefined);
  const outAsks = [];
  let unresolvedAsks = 0;
  for (const a of asks) {
    const text = storedText(a.text);
    let key = askKeyFromAnswer(a.ask);
    if (!key) key = await resolveKey(a.title, text);
    if (!key) unresolvedAsks++;
    outAsks.push({ id: a.ask, key: key || null, title: a.title, textSha256: sha256(text) });
  }
  const outIdeas = [];
  let unresolvedIdeas = 0;
  for (const [id, title] of ideaLines) {
    const row = { id, title };
    if (rich && rich[id] && storedText(rich[id].desc)) {
      const text = storedText(rich[id].desc);
      row.key = await resolveKey(title, text);
      row.textSha256 = sha256(text);
      row.linkedRequestTitles = rich[id].linked;
      if (!row.key) unresolvedIdeas++;
    }
    outIdeas.push(row);
    if (rich && outIdeas.length % 100 === 0) console.log(dir, 'ideas', outIdeas.length, 'unresolved', unresolvedIdeas);
  }
  const dest = path.join(out, meta.name);
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'asks.json'), JSON.stringify(outAsks, null, 1) + '\n');
  fs.writeFileSync(path.join(dest, 'ideas.json'), JSON.stringify(outIdeas, null, 1) + '\n');
  fs.copyFileSync(path.join(base, 'answers.json'), path.join(dest, 'answers.json'));
  fs.writeFileSync(path.join(dest, 'answers.sha256'), expect + '\n');
  fs.writeFileSync(path.join(dest, 'set.json'), JSON.stringify({ name: meta.name, tracker: meta.tracker, about: meta.about, asks: asks.length, ideas: ideaLines.length }, null, 1) + '\n');
  stats[meta.name] = { asks: asks.length, unresolvedAsks, ideas: ideaLines.length, richIdeas: rich ? Object.keys(rich).length : 0, unresolvedIdeas };
  console.log(meta.name, stats[meta.name]);
}
// Apache texts are checked in `npm run evidence`; here confirm the stored text matches the tracker.
const ap = readJson(path.join(out, 'apache-spark', 'asks.json')).map((a) => a.key);
const live = await fetchDescriptions('issues.apache.org', ap);
const apAsks = readJson(path.join(src, 'apache', 'asks.json'));
let ok = 0;
for (const a of apAsks) { const k = readJson(path.join(src, 'apache', 'answers.json'))[a.ask].key; if (live[k] === storedText(a.text)) ok++; }
console.log('apache asks whose text matches the tracker:', ok, '/', apAsks.length);
console.log(JSON.stringify(stats));
