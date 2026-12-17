// Fills a Jira Cloud project with a small, realistic scrum backlog written in plain language: about 40 ideas as Epics,
// 120 requests as Stories and Bugs, and "relates to" links from requests to ideas. It uses only the Jira REST API and holds
// no text from any public tracker. Run it on a site you own:
//   JIRA_SITE=https://your-site.atlassian.net JIRA_EMAIL=you@example.com JIRA_TOKEN=... node scripts/make-real-project.mjs PROJECTKEY
// Add --dry-run to print the plan without writing anything. Run it again and it adds nothing twice (issues carry the label
// "demo-backlog" and are found by their summary).
const key = process.argv[2];
const dry = process.argv.includes('--dry-run');
const { JIRA_SITE, JIRA_EMAIL, JIRA_TOKEN } = process.env;
if (!key || (!dry && !(JIRA_SITE && JIRA_EMAIL && JIRA_TOKEN))) {
  console.error('Usage: JIRA_SITE=... JIRA_EMAIL=... JIRA_TOKEN=... node scripts/make-real-project.mjs PROJECTKEY [--dry-run]');
  process.exit(2);
}

// A tiny seeded generator, so every run makes the same backlog.
let seed = 20260101;
const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (list) => list[Math.floor(rand() * list.length)];

const AREAS = [
  { name: 'invoices', ideas: ['Send invoices in the customer\'s own currency', 'Remind customers before an invoice is late', 'Let customers pay an invoice in two parts', 'Add a purchase order number to every invoice'], asks: ['I need to bill my German clients in euros, not dollars', 'Our clients keep forgetting to pay, can the system nudge them', 'A customer wants to pay half now and half next month', 'Accounting rejects invoices without a PO number', 'Please show prices in the buyer\'s currency'] },
  { name: 'reports', ideas: ['Schedule a weekly report by email', 'Export any table to a spreadsheet', 'Show a year-on-year line on every chart', 'Share a report with someone outside the team'], asks: ['Can the Monday report arrive in my inbox without me opening the app', 'I copy this table into a spreadsheet every Friday', 'My boss always asks how this compares to last year', 'An outside auditor needs to see one report only'] },
  { name: 'mobile', ideas: ['Work offline on the phone and sync later', 'Scan a receipt with the phone camera', 'Fingerprint login on the phone app', 'Dark theme for the phone app'], asks: ['No signal on the factory floor, the app just spins', 'Typing in receipt amounts by hand is slow', 'Typing my password on a phone is painful', 'The white screen hurts my eyes at night'] },
  { name: 'team', ideas: ['Give each team its own dashboard', 'Let managers approve time off from the phone', 'Show who is on holiday in the calendar', 'Add a shared notes page to each project'], asks: ['Every team sees everyone\'s numbers and it is noisy', 'I approve leave from the train, the site is not made for that', 'I never know who is away when I plan a meeting', 'We keep project notes in a separate document nobody finds'] },
  { name: 'security', ideas: ['Sign in with the company account', 'Show a log of who changed what', 'Ask for a second step when signing in', 'Remove a leaver\'s access in one click'], asks: ['Too many passwords, we already have company sign-in', 'Someone changed a price and nobody knows who', 'Our insurer asks us for two-step sign-in', 'A colleague left on Friday and could still log in on Monday'] },
  { name: 'search', ideas: ['Search inside attached files', 'Save a search and get told when it has new results', 'Find things by typing a few letters of the name', 'Filter results by a date range'], asks: ['The contract is a PDF and search cannot find the word inside it', 'I run the same search every morning to see what is new', 'I only remember the first part of the customer name', 'I just want last quarter\'s items'] },
];
const OPENERS = ['Hi, ', 'Hello team, ', '', 'Quick one: ', 'Not sure where to put this, but ', 'Our customers keep asking. '];
const ENDERS = ['', ' Thanks!', ' This would save us hours.', ' Is it planned?', ' Happy to explain more.'];
const PEOPLE = ['Mara', 'Jonas', 'Aiko', 'Tomas', 'Lena', 'Omar', 'Priya', 'Sven', 'Ines', 'Kofi', 'Yara', 'Nils'];

const ideas = [];
const requests = [];
for (const area of AREAS) for (const idea of area.ideas) ideas.push({ summary: idea, area });
while (ideas.length < 40) { const base = pick(AREAS); ideas.push({ summary: `${pick(base.ideas)} (${pick(['for admins', 'for small teams', 'for partners', 'for new users'])})`, area: base }); }
const uniq = new Set(); const ideaList = ideas.filter((i) => (uniq.has(i.summary) ? false : uniq.add(i.summary)));
const TEAMS = ['finance', 'support', 'sales', 'operations', 'a customer', 'the warehouse', 'HR'];
const taken = new Set();
while (requests.length < 120) {
  const idea = ideaList[Math.floor(rand() ** 1.6 * ideaList.length)]; // a few ideas attract many requests, as in real life
  const ask = pick(idea.area.asks);
  const opener = pick(OPENERS);
  const body = `${opener}${opener ? ask[0].toLowerCase() + ask.slice(1) : ask}.${pick(ENDERS)}`.replace(/^./, (c) => c.toUpperCase());
  const team = pick(TEAMS);
  const summary = `${ask.slice(0, 90)} (${team}, ${pick(PEOPLE)})`;
  if (taken.has(summary)) continue;
  taken.add(summary);
  requests.push({ summary, description: `${pick(PEOPLE)} from ${team} wrote: ${body}`, type: rand() < 0.3 ? 'Bug' : 'Story', idea });
}

console.log(`Plan: ${ideaList.length} Epics as ideas, ${requests.length} Stories and Bugs as requests, ${requests.length} "relates to" links.`);
if (dry) { console.log(ideaList.slice(0, 3).map((i) => `  idea: ${i.summary}`).join('\n')); console.log(requests.slice(0, 3).map((r) => `  ${r.type}: ${r.summary}`).join('\n')); process.exit(0); }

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

const project = await jira(`/rest/api/3/project/${key}`);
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
    const res = await jira('/rest/api/3/issue/bulk', { method: 'POST', body: JSON.stringify({ issueUpdates: part.map((i) => ({ fields: { project: { key }, issuetype: { name: i.type || type }, summary: i.summary, description: adf(i.description || i.summary), labels: ['demo-backlog'] } })) }) });
    res.issues.forEach((made, n) => have.set(part[n].summary, made.key));
    console.log(`  created ${Math.min(s + 50, todo.length)} of ${todo.length} ${type === 'Epic' ? 'ideas' : 'requests'}`);
  }
}
await create(ideaList, 'Epic');
const seen = new Set();
const uniqueRequests = requests.filter((r) => (seen.has(r.summary) ? false : seen.add(r.summary)));
await create(uniqueRequests, 'Story');

// About two in five requests are closed, the way a real backlog looks. The workflow decides which status counts as done.
let closed = 0;
for (const r of uniqueRequests.filter((_, n) => n % 5 < 2)) {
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
