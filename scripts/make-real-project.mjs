// Fills a Jira Cloud project with a small, realistic scrum backlog written in plain language: 39 ideas as Epics,
// 120 requests as Stories and Bugs, and "relates to" links from each request to its own idea. Every request is written from
// its own idea's asks (scripts/lib/real-backlog.mjs), so the links are true. It uses only the Jira REST API and holds no text
// from any public tracker. Run it on a site you own:
//   JIRA_SITE=https://your-site.atlassian.net JIRA_EMAIL=you@example.com JIRA_TOKEN=... node scripts/make-real-project.mjs PROJECTKEY
// Options:
//   --project-name "Name"   create the scrum project PROJECTKEY with this name when it does not exist yet
//   --reporters id1,id2,..  Atlassian account ids (or JIRA_REPORTERS) to file the requests as, in turn; without them every issue is
//                           filed by the token's owner, so every idea counts one person
//   --seed N                another backlog; the default always gives the same one
//   --dry-run               print the plan without writing anything
// Run it again and it adds nothing twice (issues carry the label "demo-backlog" and are found by their summary).
import { buildBacklog } from './lib/real-backlog.mjs';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const flagValues = new Set(['--project-name', '--reporters', '--seed']);
const positional = args.filter((a, i) => !a.startsWith('--') && !flagValues.has(args[i - 1]));
const key = positional[0];
const projectName = flag('project-name');
const reporters = (flag('reporters') || process.env.JIRA_REPORTERS || '').split(',').map((x) => x.trim()).filter(Boolean);
const seed = Number(flag('seed')) || 20260101;
const dry = args.includes('--dry-run');
const { JIRA_SITE, JIRA_EMAIL, JIRA_TOKEN } = process.env;
if (!key || (!dry && !(JIRA_SITE && JIRA_EMAIL && JIRA_TOKEN))) {
  console.error('Usage: JIRA_SITE=... JIRA_EMAIL=... JIRA_TOKEN=... node scripts/make-real-project.mjs PROJECTKEY [--project-name NAME] [--reporters id1,id2] [--seed N] [--dry-run]');
  process.exit(2);
}

const backlog = buildBacklog({ seed });
const ideaList = backlog.ideas;
const requests = backlog.requests.map((r) => ({ ...r, idea: ideaList[r.idea] }));

console.log(`Plan: ${ideaList.length} Epics as ideas, ${requests.length} Stories and Bugs as requests, ${requests.length} "relates to" links.`);
if (dry) {
  console.log(`Closed: ${requests.filter((r) => r.closed).length}. Reporters: ${reporters.length || 'the token owner only'}.`); console.log(ideaList.slice(0, 3).map((i) => `  idea: ${i.summary}`).join('\n')); console.log(requests.slice(0, 3).map((r) => `  ${r.type}: ${r.summary}`).join('\n')); process.exit(0); }

const auth = `Basic ${Buffer.from(`${JIRA_EMAIL}:${JIRA_TOKEN}`).toString('base64')}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function jira(path, init = {}) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(`${JIRA_SITE}${path}`, { ...init, headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json', ...(init.headers || {}) } });
    if (res.status === 429 || res.status === 503) { await sleep(Math.max(1000, Number(res.headers.get('retry-after') || 2) * 1000)); continue; }
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  throw new Error(`Jira kept refusing ${path}`);
}
const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

let project;
try { project = await jira(`/rest/api/3/project/${key}`); } catch (e) {
  if (!projectName || !/: 404 /.test(String(e.message))) throw e;
  const me = await jira('/rest/api/3/myself');
  project = await jira('/rest/api/3/project', { method: 'POST', body: JSON.stringify({ key, name: projectName, projectTypeKey: 'software', projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-agility-scrum', leadAccountId: me.accountId, assigneeType: 'PROJECT_LEAD' }) });
  console.log(`Created project ${key} (${projectName}).`);
  project = await jira(`/rest/api/3/project/${key}`);
}
const names = (project.issueTypes || []).map((t) => t.name);
for (const need of ['Epic', 'Story', 'Bug']) if (!names.includes(need)) throw new Error(`Project ${key} has no ${need} issue type (it has ${names.join(', ')}).`);
const linkTypes = (await jira('/rest/api/3/issueLinkType')).issueLinkTypes;
const relates = linkTypes.find((t) => t.name === 'Relates') || linkTypes.find((t) => t.inward === t.outward);
if (!relates) throw new Error('This site has no "relates to" link type.');

const have = new Map();
let token = null;
do {
  const page = await jira('/rest/api/3/search/jql', { method: 'POST', body: JSON.stringify({ jql: `project = "${key}" AND labels = "demo-backlog"`, fields: ['summary'], maxResults: 100, ...(token ? { nextPageToken: token } : {}) }) });
  for (const i of page.issues) have.set(i.fields.summary, i.key);
  token = page.nextPageToken || null;
} while (token);
console.log(`Already there: ${have.size} issues.`);

async function create(items, type) {
  const todo = items.filter((i) => !have.has(i.summary));
  for (let s = 0; s < todo.length; s += 50) {
    const part = todo.slice(s, s + 50);
    const res = await jira('/rest/api/3/issue/bulk', { method: 'POST', body: JSON.stringify({ issueUpdates: part.map((i) => ({ fields: { project: { key }, issuetype: { name: i.type || type }, summary: i.summary, description: adf(i.description || i.summary), labels: ['demo-backlog'], ...(i.reporter ? { reporter: { accountId: i.reporter } } : {}) } })) }) });
    res.issues.forEach((made, n) => have.set(part[n].summary, made.key));
    console.log(`  created ${Math.min(s + 50, todo.length)} of ${todo.length} ${type === 'Epic' ? 'ideas' : 'requests'}`);
  }
}
await create(ideaList, 'Epic');
const seen = new Set();
const uniqueRequests = requests.filter((r) => (seen.has(r.summary) ? false : seen.add(r.summary))).map((r, n) => ({ ...r, reporter: reporters.length ? reporters[n % reporters.length] : null }));
await create(uniqueRequests, 'Story');

// About two in five requests are closed (chosen by the backlog, not by position), the way a real backlog looks. The workflow decides which status counts as done.
let closed = 0;
for (const r of uniqueRequests.filter((r) => r.closed)) {
  const k = have.get(r.summary);
  const options = (await jira(`/rest/api/3/issue/${k}/transitions`)).transitions.filter((t) => t.to && t.to.statusCategory && t.to.statusCategory.key === 'done');
  if (!options.length) continue;
  await jira(`/rest/api/3/issue/${k}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: options[0].id } }) }).catch(() => {});
  closed += 1;
}
console.log(`Closed ${closed} requests.`);

let linked = 0;
for (const r of uniqueRequests) {
  const from = have.get(r.summary); const to = have.get(r.idea.summary);
  const existing = await jira(`/rest/api/3/issue/${from}?fields=issuelinks`);
  if ((existing.fields.issuelinks || []).some((l) => (l.outwardIssue || l.inwardIssue).key === to)) continue;
  await jira('/rest/api/3/issueLink', { method: 'POST', body: JSON.stringify({ type: { name: relates.name }, inwardIssue: { key: from }, outwardIssue: { key: to } }) });
  linked += 1;
  if (linked % 20 === 0) console.log(`  linked ${linked}`);
}
console.log(`Done. ${ideaList.length} ideas, ${uniqueRequests.length} requests, ${linked} new links in ${key}.`);
