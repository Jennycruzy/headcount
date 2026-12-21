'use strict';
// An in-memory Jira with the calls the app makes, for tests. It answers in the shapes Jira Cloud uses.

/** Stands in for the Forge route tag: encodes the interpolated values. */
const route = (strings, ...vals) => strings.reduce((a, s, i) => a + s + (i < vals.length ? encodeURIComponent(vals[i]) : ''), '');

const response = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name) => { const k = Object.keys(headers).find((h) => h.toLowerCase() === String(name).toLowerCase()); return k ? String(headers[k]) : null; } },
  json: async () => body,
  text: async () => (body === undefined || body === null ? '' : JSON.stringify(body)),
});

const NEW = { key: 'new', name: 'To Do' };
const DONE = { key: 'done', name: 'Done' };

/**
 * @param {{ projects?: string[], issueTypes?: string[], flip?: boolean, resolutionScreen?: boolean, maxBulk?: number }} options
 *  flip: this site reads a new link the other way round from the first guess.
 */
function createFakeJira(options = {}) {
  const issues = new Map(); // key -> issue
  const counters = new Map();
  const links = new Map(); // id -> { id, type, from, to }  (from "duplicates" to, for the Duplicate type)
  let linkId = 1000;
  const calls = [];
  const failures = [];
  const projects = new Set(options.projects || ['HC']);
  const issueTypes = options.issueTypes || ['Task', 'Bug', 'Subtask'];
  const maxBulk = options.maxBulk || 50;
  const linkTypes = [{ id: '10000', name: 'Duplicate', inward: 'is duplicated by', outward: 'duplicates' }, { id: '10001', name: 'Relates', inward: 'relates to', outward: 'relates to' }];
  const users = new Map();

  function nextKey(project) {
    const n = (counters.get(project) || 0) + 1;
    counters.set(project, n);
    return `${project}-${n}`;
  }
  function addIssue(project, fields, extra = {}) {
    const key = nextKey(project);
    const issue = {
      key, project, props: {}, created: extra.created || '2026-12-16T10:00:00.000+0000',
      fields: { summary: fields.summary, description: fields.description || null, labels: fields.labels || [], issuetype: typeof fields.issuetype === 'string' ? { name: fields.issuetype } : fields.issuetype, status: { name: NEW.name, statusCategory: { key: NEW.key } }, resolution: null, votes: { votes: 0 }, reporter: { accountId: 'app-1', accountType: 'app' }, comment: { comments: [] }, ...extra },
    };
    issues.set(key, issue);
    return issue;
  }

  const linksOf = (key) => [...links.values()].filter((l) => l.from === key || l.to === key);
  // From the point of view of `key`: the entry as Jira lists it in issuelinks.
  function entryFor(key, l) {
    const type = linkTypes.find((t) => t.name === l.type);
    const holder = l.from === key;
    // Normal reading: the issue that holds the outward verb lists the other issue as outwardIssue.
    const other = holder ? l.to : l.from;
    const ref = issues.get(other);
    const refObj = { key: other, fields: { summary: ref.fields.summary } };
    return { id: l.id, type: { name: type.name, inward: type.inward, outward: type.outward }, ...(holder ? { outwardIssue: refObj } : { inwardIssue: refObj }) };
  }
  function render(issue, wanted) {
    const fields = {};
    const all = { ...issue.fields, issuelinks: linksOf(issue.key).map((l) => entryFor(issue.key, l)), created: issue.created };
    for (const f of wanted || Object.keys(all)) if (f in all) fields[f] = all[f];
    return { key: issue.key, id: issue.key.replace(/\D/g, ''), fields };
  }
  const evaluate = (jql) => {
    const proj = /project in \(([^)]*)\)/.exec(jql);
    const one = /project = "([^"]+)"/.exec(jql);
    const set = proj ? proj[1].split(',').map((x) => x.trim().replace(/"/g, '')) : one ? [one[1]] : null;
    const keyIn = /key in \(([^)]*)\)/.exec(jql);
    const keyEq = /key = "([^"]+)"/.exec(jql);
    const label = /labels = "([^"]+)"\s*(?:$|\))/.exec(jql.replace(/ OR .*$/, ')'));
    const notDone = /statusCategory != Done/.test(jql);
    const typeIn = /issuetype in \(([^)]*)\)/.exec(jql);
    const typeNames = typeIn ? typeIn[1].split(',').map((x) => x.trim().replace(/^"|"$/g, '').replace(/\\(.)/g, '$1')) : null;
    const typeEq = /issuetype = "((?:[^"\\]|\\.)*)"/.exec(jql);
    const orLabel = /labels = "headcount-idea" OR issuetype in/.test(jql);
    const counted = /headcountPeople >= (\d+)/.exec(jql);
    const notIn = /project not in \(([^)]*)\)/.exec(jql);
    return (issue) => {
      if (counted && !(issue.props.headcount && issue.props.headcount.people >= Number(counted[1]))) return false;
      if (notIn && notIn[1].split(',').map((x) => x.trim().replace(/"/g, '')).includes(issue.project)) return false;
      if (set && !set.includes(issue.project)) return false;
      if (keyIn && !keyIn[1].split(',').map((x) => x.trim().replace(/"/g, '')).includes(issue.key)) return false;
      if (keyEq && issue.key !== keyEq[1]) return false;
      if (notDone && issue.fields.status.statusCategory.key === 'done') return false;
      if (typeEq && issue.fields.issuetype.name !== typeEq[1].replace(/\\(.)/g, '$1')) return false;
      if (typeNames) { const hasLabel = orLabel && issue.fields.labels.includes('headcount-idea'); return hasLabel || typeNames.includes(issue.fields.issuetype.name); }
      if (label && !/ AND labels = "headcount-idea"/.test(jql) && !issue.fields.labels.includes(label[1])) return false;
      return true;
    };
  };

  async function request(path, init = {}) {
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, path, body });
    const idx = failures.findIndex((f) => f.test(method, path));
    if (idx >= 0) { const f = failures[idx]; if (!f.keep) failures.splice(idx, 1); return response(f.status, { errorMessages: ['injected failure'] }, f.headers); }
    let m;
    if ((m = /^\/rest\/api\/3\/project\/([^/?]+)$/.exec(path)) && method === 'GET') {
      const key = decodeURIComponent(m[1]);
      if (!projects.has(key)) return response(404, { errorMessages: ['No project'] });
      return response(200, { key, issueTypes: issueTypes.map((n) => ({ name: n, subtask: n === 'Subtask' })) });
    }
    if (path === '/rest/api/3/search/jql' && method === 'POST') {
      const match = evaluate(body.jql);
      const named = /project = "([^"]+)"/.exec(body.jql);
      if (named && !projects.has(named[1])) return response(400, { errorMessages: [`The value '${named[1]}' does not exist for the field 'project'.`] });
      const all = [...issues.values()].filter(match);
      if (/ORDER BY headcountPeople DESC/.test(body.jql)) all.sort((a, b) => b.props.headcount.people - a.props.headcount.people);
      const start = body.nextPageToken ? Number(body.nextPageToken) : 0;
      const size = body.maxResults || 50;
      const page = all.slice(start, start + size).map((i) => {
        const r = render(i, body.fields);
        if (body.properties) { r.properties = {}; for (const p of body.properties) if (p in i.props) r.properties[p] = i.props[p]; }
        return r;
      });
      const end = start + size;
      return response(200, { issues: page, ...(end < all.length ? { nextPageToken: String(end) } : { isLast: true }) });
    }
    if (path === '/rest/api/3/search/approximate-count' && method === 'POST') {
      const match = evaluate(body.jql);
      return response(200, { count: [...issues.values()].filter(match).length });
    }
    if (path === '/rest/api/3/issue/bulk' && method === 'POST') {
      if (body.issueUpdates.length > maxBulk) return response(400, { errors: [{ message: 'too many' }] });
      const bad = body.issueUpdates.find((u) => !issueTypes.includes(u.fields.issuetype.name) || !projects.has(u.fields.project.key));
      if (bad) return response(400, { errors: [{ message: 'bad issue type or project' }] });
      const created = body.issueUpdates.map((u) => addIssue(u.fields.project.key, u.fields));
      return response(201, { issues: created.map((c) => ({ key: c.key })), errors: [] });
    }
    if (path === '/rest/api/3/issue' && method === 'POST') {
      const created = addIssue(body.fields.project.key, body.fields, { reporter: { accountId: 'user-1', accountType: 'atlassian' } });
      return response(201, { key: created.key });
    }
    if ((m = /^\/rest\/api\/3\/issue\/([^/]+)\/comment$/.exec(path)) && method === 'POST') {
      const issue = issues.get(decodeURIComponent(m[1]));
      if (!issue) return response(404, {});
      const comment = { id: String(issue.fields.comment.comments.length + 1), body: body.body, author: { accountId: 'user-1', accountType: 'atlassian' } };
      issue.fields.comment.comments.push(comment);
      return response(201, comment);
    }
    if (path === '/rest/api/3/field' && method === 'GET') return response(200, [{ id: 'summary', name: 'Summary' }, ...(options.fields || [])]);
    if ((m = /^\/rest\/api\/3\/app\/field\/([^/]+)\/value\?generateChangelog=false$/.exec(path)) && method === 'PUT') {
      const id = decodeURIComponent(m[1]);
      if (!(options.fields || []).some((f) => f.id === id)) return response(404, {});
      for (const u of body.updates) for (const n of u.issueIds) {
        if (typeof n !== 'number') return response(400, {});
        const issue = [...issues.values()].find((i) => i.key.replace(/\D/g, '') === String(n));
        if (!issue) return response(400, {});
        issue.fields[id] = u.value;
      }
      return response(204);
    }
    if ((m = /^\/rest\/api\/3\/issue\/([^/]+)\/properties\/([^/]+)$/.exec(path))) {
      const issue = issues.get(decodeURIComponent(m[1]));
      const name = decodeURIComponent(m[2]);
      if (!issue) return response(404, {});
      if (method === 'PUT') { issue.props[name] = body; return response(200, {}); }
      if (method === 'GET') return name in issue.props ? response(200, { key: name, value: issue.props[name] }) : response(404, {});
    }
    if ((m = /^\/rest\/api\/3\/issue\/([^/?]+)\/transitions(\?.*)?$/.exec(path))) {
      const issue = issues.get(decodeURIComponent(m[1]));
      if (!issue) return response(404, {});
      if (method === 'GET') {
        if (issue.fields.status.statusCategory.key === 'done') return response(200, { transitions: [{ id: '11', name: 'Reopen', to: { statusCategory: { key: 'new' } } }] });
        return response(200, { transitions: [{ id: '31', name: 'Done', to: { name: 'Done', statusCategory: { key: 'done' } }, fields: options.resolutionScreen === false ? {} : { resolution: { required: false } } }] });
      }
      if (method === 'POST') {
        if (body.fields && body.fields.resolution && options.resolutionScreen === false) return response(400, { errors: { resolution: 'not on screen' } });
        if (body.transition.id === '11') { issue.fields.status = { name: 'To Do', statusCategory: { key: 'new' } }; issue.fields.resolution = null; return response(204); }
        issue.fields.status = { name: 'Done', statusCategory: { key: 'done' } };
        issue.fields.resolution = body.fields && body.fields.resolution ? body.fields.resolution : null;
        return response(204);
      }
    }
    if ((m = /^\/rest\/api\/3\/issue\/([^/?]+)(\?.*)?$/.exec(path)) && method === 'GET') {
      const issue = issues.get(decodeURIComponent(m[1]));
      if (!issue) return response(404, {});
      const wanted = /fields=([^&]+)/.exec(path);
      return response(200, render(issue, wanted ? wanted[1].split(',') : null));
    }
    if (path === '/rest/api/3/issueLinkType' && method === 'GET') return response(200, { issueLinkTypes: linkTypes });
    if (path === '/rest/api/3/issueLink' && method === 'POST') {
      const { type, inwardIssue, outwardIssue } = body;
      if (!issues.has(inwardIssue.key) || !issues.has(outwardIssue.key)) return response(404, {});
      // First guess of the app: the request is the outward issue. A flipped site reads it the other way.
      const record = options.flip ? { from: inwardIssue.key, to: outwardIssue.key } : { from: outwardIssue.key, to: inwardIssue.key };
      const id = String(++linkId);
      links.set(id, { id, type: type.name, ...record });
      return response(201);
    }
    if ((m = /^\/rest\/api\/3\/issueLink\/([^/]+)$/.exec(path)) && method === 'DELETE') {
      links.delete(decodeURIComponent(m[1]));
      return response(204);
    }
    if ((m = /^\/rest\/api\/3\/user\?accountId=(.+)$/.exec(path))) {
      const id = decodeURIComponent(m[1]);
      return users.has(id) ? response(200, { accountId: id, displayName: users.get(id) }) : response(404, {});
    }
    return response(500, { errorMessages: [`fake Jira does not know ${method} ${path}`] });
  }

  return {
    request, route, calls, issues, links, users,
    failNext: (test, status = 500, keep = false, headers = {}) => failures.push({ test, status, keep, headers }),
    clearFailures: () => { failures.length = 0; },
    writes: () => calls.filter((c) => c.method !== 'GET' && c.path !== '/rest/api/3/search/jql'),
    clearCalls: () => { calls.length = 0; },
    addIssue: (project, fields, extra) => addIssue(project, fields, extra),
    setStatusDone: (key) => { issues.get(key).fields.status = { name: 'Done', statusCategory: { key: 'done' } }; },
    link: (type, from, to) => { const id = String(++linkId); links.set(id, { id, type, from, to }); return id; },
  };
}

class MemoryQueue {
  /** Runs each pushed job in the background, like the real queue runs consumers. */
  constructor(consume) { this.consume = consume; this.running = new Set(); this.errors = []; }
  async push(events) {
    for (const e of [].concat(events)) {
      const p = new Promise((resolve) => setImmediate(resolve)).then(() => this.consume(e)).catch((err) => { this.errors.push(err); }).finally(() => this.running.delete(p));
      this.running.add(p);
    }
    return { jobId: 'job' };
  }
  async idle() { while (this.running.size) await Promise.all([...this.running]); }
}

module.exports = { createFakeJira, MemoryQueue, route };
