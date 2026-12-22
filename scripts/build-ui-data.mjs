// Bundles the numbers the interface shows: the sample backlog (for the Map before and while it loads) and the
// measured results. Runs before every interface build; nothing here is typed by hand.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './lib/tracker.mjs';

const require = createRequire(import.meta.url);
const { unpackVector } = require(path.join(ROOT, 'src/matcher/vectors.js'));
const { layoutClusters } = require(path.join(ROOT, 'src/engine/layout.js'));
const { prepareSample, EXAMPLE_IDEA } = require(path.join(ROOT, 'src/sample.js'));
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
// The same split the app makes: the backlog the sample loads, and the requests held back for the morning queue.
const prepared = prepareSample(read('app/sample/snapshot.json'), read('app/sample/vectors.json'));
const { snapshot, vectors } = prepared;
const results = read('evidence/results.json');
const out = path.join(ROOT, 'static/headcount-ui/src/generated');
fs.mkdirSync(out, { recursive: true });

// The sample's groups, named by reading the ideas in them. A team's own groups are named by their most telling words.
const GROUP_NAMES = {
  'custom · values · hide': 'Fields and forms', 'order · sort · sprint': 'Sorting and sprints', 'kanban · template · board': 'Boards and templates',
  'comment · email · comments': 'Comments and email', 'group · groups · mentions': 'Groups and mentions', 'export · csv · import': 'Export and import',
  'sub · default · clone': 'Issue types and versions', 'admins · disable · default': 'Admin and permissions', 'custom · work · desk': 'Issue view and logs',
};
const { points: pts, clusters: found } = layoutClusters(snapshot.ideas.map((i) => unpackVector(vectors[i.key].title)), snapshot.ideas.map((i) => i.title));
const clusters = found.map((c) => {
  if (!GROUP_NAMES[c.label]) throw new Error(`No name for the group "${c.label}"`);
  return { ...c, label: GROUP_NAMES[c.label] };
});
const ideas = snapshot.ideas.map((i, n) => ({
  k: i.key, t: i.title, x: pts[n].x, y: pts[n].y, c: pts[n].c, status: i.status, created: i.created.slice(0, 10), votes: i.votes,
  own: new Set([i.reporter, ...i.commenters].filter(Boolean)).size,
  people: i.summary.distinctPeople, votesNotCounted: i.summary.votesOnClosedRequests, closed: i.summary.closedRequests,
  reqs: i.requests.map((r) => ({ k: r.key, t: r.title, d: r.created.slice(0, 10), v: r.votes, depth: r.depth, parent: r.parent })),
}));
// What the queue holds: the held-back closed requests and the recent suggestions (the public answer stays out of the bundle).
const incoming = [...(snapshot.heldBack || []), ...(snapshot.incoming || [])].map((r) => ({ k: r.key, t: r.title, d: r.created.slice(0, 10), v: r.votes }));
fs.writeFileSync(path.join(out, 'sample-ui.json'), JSON.stringify({ source: snapshot.source, fetched: snapshot.fetched, example: EXAMPLE_IDEA, clusters, ideas, incoming, deadEnds: snapshot.closedWithoutOpenIdea.map((r) => ({ k: r.key, t: r.title, v: r.votes })) }));

// Public people data for the dev harness only (the Forge app reads people from Jira).
const people = {};
for (const i of snapshot.ideas) people[i.key] = { r: i.reporter, m: i.commenters, reqs: i.requests.map((r) => ({ k: r.key, r: r.reporter, m: r.commenters })) };
for (const h of prepared.heldBack) people[`held:${h.key}`] = { answer: h.answer, r: h.reporter, m: h.commenters, votes: h.votes };
fs.mkdirSync(path.join(ROOT, 'static/headcount-ui/dev/generated'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'static/headcount-ui/dev/generated/sample-people.json'), JSON.stringify(people));

// Each test links to its own requests on the public tracker, as one search. A request whose public key is not known is left out and counted.
const TRACKER = { 'jira.atlassian.com': 'https://jira.atlassian.com', 'issues.apache.org': 'https://issues.apache.org/jira' };
const requestsOf = (name, tracker) => {
  const asks = read(`evidence/sets/${name}/asks.json`);
  const keys = asks.map((a) => a.key).filter(Boolean);
  return { url: `${TRACKER[tracker]}/issues/?jql=${encodeURIComponent(`key in (${keys.join(',')})`)}`, linked: keys.length, requests: asks.length };
};
const label = { 'hard-300': 'Hard set, 300 ideas', 'filed-2026': 'Requests filed in 2026, 300 ideas', 'ideas-1500': '1,500 ideas', 'apache-spark': 'Apache Spark, 1,500 issues' };
const sets = Object.entries(results.sets).map(([name, s]) => ({
  name, label: label[name], tracker: s.tracker, source: requestsOf(name, s.tracker), ideas: s.ideas, withIdea: s.all.withIdea, withoutIdea: s.all.withoutIdea,
  firstPick: s.all.firstPick, top3: s.all.top3, keywordFirstPick: s.all.keywordFirstPick, keywordTop3: s.all.keywordTop3,
  byConfidence: s.all.byConfidence, refusedCorrectly: s.all.refusedCorrectly, tuning: s.tuningHalf, heldOut: s.heldOutHalf,
}));
const st = read('evidence/selftest.json');
const selftest = { n: st.n, filedFrom: st.filedFrom, filedTo: st.filedTo, replay: st.replay, keyword: st.keyword, cold: st.cold, keywordCold: st.keywordCold, byWord: st.byWord, every: st.every, queue: { n: st.queue.n, byWord: st.queue.byWord }, misses: st.misses.length, inTop3: st.misses.filter((m) => m.inTop3).length };
fs.writeFileSync(path.join(out, 'evidence-ui.json'), JSON.stringify({ selftest, sets, tradeoff: results.noMatchTradeoff, matcher: results.matcher.params || null, model: results.model.name }));
console.log('ui data', ideas.length, 'ideas', incoming.length, 'incoming', sets.length, 'sets');
