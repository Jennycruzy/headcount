// Builds app/sample/snapshot.json from jira.atlassian.com (anonymous, at most two requests a second).
// Keeps only facts: key, title, dates, status, votes, links, and salted hashes of public account ids.
// No descriptions and no comment text are stored.
import fs from 'node:fs';
import path from 'node:path';
import { cachedSearch, sha256, ROOT } from './lib/tracker.mjs';
import { walkRequests } from './lib/chains.mjs';

const BASE = 'https://jira.atlassian.com';
const PROJECTS = 'JRACLOUD,CONFCLOUD,JSWCLOUD,JSDCLOUD';
const WANT_IDEAS = 300;
const MUST_HAVE = ['JRACLOUD-87269', 'JRACLOUD-34049'];
const DEAD_ENDS = ['JRACLOUD-91573', 'JRACLOUD-91574', 'JRACLOUD-91581'];
const SALT = 'headcount-sample-people';
const FIELDS = 'summary,created,resolutiondate,status,resolution,votes,reporter,issuelinks,comment,issuetype';

const person = (u) => (u && (u.key || u.name) ? sha256(`${SALT}:${u.key || u.name}`).slice(0, 12) : null);

function slim(issue) {
  const f = issue.fields;
  const reporter = person(f.reporter);
  const commenters = [...new Set((f.comment?.comments || []).map((c) => person(c.author)).filter(Boolean))].filter((p) => p !== reporter);
  const links = (f.issuelinks || []).map((l) => ({
    type: l.type.name,
    direction: l.inwardIssue ? 'inward' : 'outward',
    key: (l.inwardIssue || l.outwardIssue).key,
  }));
  return {
    key: issue.key,
    title: f.summary,
    url: `${BASE}/browse/${issue.key}`,
    created: f.created,
    resolved: f.resolutiondate || null,
    status: f.status?.name || null,
    resolution: f.resolution?.name || null,
    votes: f.votes?.votes ?? 0,
    comments: f.comment?.total ?? 0,
    reporter,
    commenters,
    links,
  };
}

async function byKeys(keys) {
  const out = {};
  for (let i = 0; i < keys.length; i += 50) {
    const chunk = keys.slice(i, i + 50);
    const body = await cachedSearch(BASE, `key in (${chunk.join(',')})`, FIELDS, 50);
    for (const issue of body.issues || []) out[issue.key] = slim(issue);
  }
  return out;
}

// 1. Open suggestions with duplicate links, most votes first.
const jql = `project in (${PROJECTS}) AND type = Suggestion AND resolution = Unresolved AND issueLinkType = "is duplicated by" ORDER BY votes DESC`;
const candidates = [];
for (let start = 0; candidates.length < WANT_IDEAS * 2 && start < 2000; start += 100) {
  const body = await cachedSearch(BASE, jql, FIELDS, 100, start);
  for (const issue of body.issues || []) candidates.push(slim(issue));
  if (!body.issues || body.issues.length < 100) break;
  console.log('candidates', candidates.length);
}
for (const k of MUST_HAVE) if (!candidates.some((c) => c.key === k)) Object.assign(candidates, candidates.concat(Object.values(await byKeys([k]))));

// 2. Walk each idea's duplicate chains (cycle-safe) and keep closed requests.
const seen = new Map(); // key -> row (every issue fetched)
for (const c of candidates) seen.set(c.key, c);
const ideas = [];

async function load(keys) {
  const need = keys.filter((k) => !seen.has(k));
  if (need.length) { const got = await byKeys(need); for (const [k, v] of Object.entries(got)) seen.set(k, v); }
}

for (const idea of candidates) {
  if (ideas.length >= WANT_IDEAS && !MUST_HAVE.includes(idea.key)) continue;
  const requests = await walkRequests(idea.key, seen, load);
  if (!requests.length && !MUST_HAVE.includes(idea.key)) continue;
  ideas.push({ ...idea, requests });
  if (ideas.length % 25 === 0) console.log('ideas', ideas.length);
}

// 3. Closed duplicates whose chain ends on another closed issue, kept as separate rows.
await load(DEAD_ENDS);
const deadEnds = DEAD_ENDS.map((k) => seen.get(k)).filter(Boolean);

// 3b. Incoming requests: recent open public suggestions that are not among the ideas, titles and counts only.
//     They stand in for the new requests a team gets every day, so the morning queue has real work on the sample.
const WANT_INCOMING = 30;
const ideaKeys = new Set(ideas.map((i) => i.key));
const incomingJql = `project in (${PROJECTS}) AND type = Suggestion AND resolution = Unresolved ORDER BY created DESC`;
const incoming = [];
for (let start = 0; incoming.length < WANT_INCOMING && start < 300; start += 50) {
  const body = await cachedSearch(BASE, incomingJql, FIELDS, 50, start);
  for (const issue of body.issues || []) {
    const row = slim(issue);
    if (ideaKeys.has(row.key) || row.links.length) continue;
    incoming.push(row);
    if (incoming.length >= WANT_INCOMING) break;
  }
  if (!body.issues || body.issues.length < 50) break;
}

// 4. Summary numbers.
const people = new Set();
let closed = 0; let chains = 0; let stranded = 0;
const heroes = {};
for (const idea of ideas) {
  const set = new Set([idea.reporter, ...idea.commenters].filter(Boolean));
  let strandedHere = 0;
  for (const r of idea.requests) { closed += 1; if (r.depth > 1) chains += 1; strandedHere += r.votes; if (r.reporter) set.add(r.reporter); r.commenters.forEach((c) => set.add(c)); }
  stranded += strandedHere;
  set.forEach((p) => people.add(p));
  idea.summary = { votesShown: idea.votes, votesOnClosedRequests: strandedHere, distinctPeople: set.size, closedRequests: idea.requests.length };
  heroes[idea.key] = idea.summary;
}
ideas.sort((a, b) => b.votes - a.votes);

const snapshot = {
  source: 'https://jira.atlassian.com',
  fetched: new Date().toISOString().slice(0, 10),
  note: 'Public facts only: keys, titles, dates, status, votes, links, and salted hashes of public account ids. No descriptions or comment text.',
  projects: PROJECTS.split(','),
  ideas,
  closedWithoutOpenIdea: deadEnds,
  incoming,
};
const dest = path.join(ROOT, 'app/sample/snapshot.json');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, JSON.stringify(snapshot));
fs.writeFileSync(path.join(ROOT, 'evidence/sample.sha256'), sha256(fs.readFileSync(dest)) + '\n');

console.log('incoming requests', incoming.length);
console.log(JSON.stringify({ ideas: ideas.length, closedRequests: closed, chainedRequests: chains, distinctPeople: people.size, votesOnClosedRequests: stranded, bytes: fs.statSync(dest).size }, null, 1));
for (const k of [...MUST_HAVE]) console.log(k, JSON.stringify(heroes[k] || 'missing'));
for (const d of deadEnds) console.log('closed, no open idea:', d.key, d.status, d.resolution, 'votes', d.votes, 'links', d.links.map((l) => `${l.type}/${l.direction}/${l.key}`).join(' '));
