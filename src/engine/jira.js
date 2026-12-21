'use strict';
// The Jira calls the app makes, in one place. `request(route, init)` is injected: in Forge it is
// api.asApp().requestJira or api.asUser().requestJira; in tests it is an in-memory Jira.
const { HeadcountError } = require('./codes');
const { pool } = require('./pool');

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };
const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

class JiraError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body; this.retryable = RETRYABLE.includes(status); }
}

const RETRYABLE = [429, 503];
const MAX_TRIES = 7;
const MAX_ONE_WAIT_MS = 30000;
const realSleep = (ms) => new Promise((res) => setTimeout(res, ms));

/** How long Jira asked us to wait: Retry-After in seconds or as a date; null when it did not say. */
function retryAfterMs(res) {
  const h = res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : null;
  if (h === null || h === undefined || h === '') return null;
  const secs = Number(h);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

/**
 * @param {(route: any, init?: any) => Promise<Response>} request @param {Function} route the Forge route template tag
 * @param {{ sleep?: (ms: number) => Promise<void>, deadline?: number|null, maxWaitMs?: number, now?: () => number, onWait?: (ms: number, status: number) => void }} [options]
 *   Every call that gets a 429 or 503 waits (Retry-After when given, else 1 s, 2 s, 4 s ... with a little jitter) and tries again.
 *   `deadline` (epoch ms) and `maxWaitMs` (total wait for one call) keep a queue job inside its time; when the next wait would
 *   pass either, the 429 or 503 is returned to the caller as an error marked `retryable`, so the job can be queued again.
 */
function createJira(request, route, options = {}) {
  const sleep = options.sleep || realSleep;
  const clock = options.now || Date.now;
  const deadline = options.deadline || null;
  const maxWaitMs = options.maxWaitMs === undefined ? 60000 : options.maxWaitMs;

  /** Sends one request; retries a 429 or 503 with backoff. Returns the last response when it gives up. */
  async function send(r, init) {
    let waited = 0;
    for (let attempt = 0; ; attempt++) {
      const res = await request(r, init);
      if (!RETRYABLE.includes(res.status)) return res;
      const asked = retryAfterMs(res);
      const own = Math.min(MAX_ONE_WAIT_MS, 1000 * 2 ** attempt) + Math.floor(Math.random() * 250);
      const wait = Math.min(MAX_ONE_WAIT_MS, asked === null ? own : Math.max(asked, 0) + Math.floor(Math.random() * 250));
      if (attempt + 1 >= MAX_TRIES || waited + wait > maxWaitMs || (deadline && clock() + wait > deadline)) return res;
      if (options.onWait) options.onWait(wait, res.status);
      waited += wait;
      await sleep(wait);
    }
  }

  async function call(r, init, { allow = [] } = {}) {
    const res = await send(r, init);
    if (res.ok || allow.includes(res.status)) return res;
    let body = null;
    try { body = await res.json(); } catch (e) { /* no body */ }
    throw new JiraError(`Jira answered ${res.status}`, res.status, body);
  }
  const post = (r, body) => call(r, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  let linkTypeCache = null;
  const readJson = async (res) => { const t = await res.text(); return t ? JSON.parse(t) : null; };

  return {
    /** The same Jira with a time limit: calls stop retrying a 429 or 503 when waiting would pass `deadline` (epoch ms). */
    withDeadline: (until) => createJira(request, route, { ...options, deadline: until }),

    /** Reads a project; a refusal is the "can't read this project" code. */
    async project(key) {
      try { return await readJson(await call(route`/rest/api/3/project/${key}`)); } catch (e) {
        if (e instanceof JiraError && [401, 403, 404].includes(e.status)) throw new HeadcountError('H001', key);
        throw e;
      }
    },

    /** All issues for a JQL, page by page. Returns { issues, truncated }. */
    async search({ jql, fields, properties = [], limit = 10000, pageSize = 100 }) {
      const issues = [];
      let token = null;
      for (;;) {
        const body = { jql, fields, maxResults: pageSize };
        if (properties.length) body.properties = properties;
        if (token) body.nextPageToken = token;
        const res = await readJson(await post(route`/rest/api/3/search/jql`, body));
        issues.push(...(res.issues || []));
        token = res.nextPageToken || null;
        if (!token || res.isLast) return { issues, truncated: false };
        if (issues.length >= limit) return { issues, truncated: true };
      }
    },

    /** How many issues match a JQL, from Jira's own count (one call, whatever the project's size). */
    async count(jql) {
      const res = await readJson(await post(route`/rest/api/3/search/approximate-count`, { jql }));
      return (res && res.count) || 0;
    },

    /** The names of every issue link type on the site. */
    async linkTypeNames() {
      const res = await readJson(await call(route`/rest/api/3/issueLinkType`));
      return (res.issueLinkTypes || []).map((t) => t.name);
    },

    /** Creates up to 50 issues in one call; returns their keys in order. */
    async bulkCreate(project, issueType, items) {
      if (!items.length) return [];
      if (items.length > 50) throw new Error('bulk create takes 50 issues at most');
      const issueUpdates = items.map((i) => ({
        fields: { project: { key: project }, issuetype: { name: issueType }, summary: i.summary, description: adf(i.description), labels: i.labels },
      }));
      const res = await readJson(await post(route`/rest/api/3/issue/bulk`, { issueUpdates }));
      if (res.errors && res.errors.length) throw new JiraError(`bulk create failed: ${JSON.stringify(res.errors).slice(0, 300)}`, 400, res.errors);
      return res.issues.map((i) => i.key);
    },

    async createIssue(project, issueType, { summary, description, labels }) {
      const body = { fields: { project: { key: project }, issuetype: { name: issueType }, summary, description: adf(description || ''), labels: labels || [] } };
      const res = await readJson(await post(route`/rest/api/3/issue`, body));
      return res.key;
    },

    /** A plain comment on an issue. */
    async addComment(issue, text) {
      const res = await readJson(await post(route`/rest/api/3/issue/${issue}/comment`, { body: adf(text) }));
      return res && res.id;
    },

    async setProperty(issue, name, value) {
      await call(route`/rest/api/3/issue/${issue}/properties/${name}`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(value) });
    },
    async getProperty(issue, name) {
      const res = await call(route`/rest/api/3/issue/${issue}/properties/${name}`, {}, { allow: [404] });
      if (res.status === 404) return null;
      return (await readJson(res)).value;
    },

    /**
     * The id of the app's own "People asking" field on this site, or null when the site does not have it.
     * `options.asking` is `{ custom: () => string }`: the field type Jira gives this app in this environment.
     */
    async askingField() {
      const asking = options.asking;
      if (!asking) return null;
      if (!asking.id) {
        const custom = asking.custom();
        const found = (await readJson(await call(route`/rest/api/3/field`))).find((f) => f.schema && f.schema.custom === custom);
        asking.id = found ? found.id : null;
      }
      return asking.id;
    },

    /** Writes the "People asking" field, so lists and exports have the number without anyone opening the idea. */
    async setAsking(fieldId, values) {
      for (let i = 0; i < values.length; i += 100) {
        const updates = values.slice(i, i + 100).map((v) => ({ issueIds: [Number(v.id)], value: v.people }));
        await call(route`/rest/api/3/app/field/${fieldId}/value?generateChangelog=false`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ updates }) });
      }
    },
    async issueId(issue) {
      return (await readJson(await call(route`/rest/api/3/issue/${issue}?fields=summary`))).id;
    },

    /**
     * Moves an issue to a status in the "done" category. Returns the transition used, or null when already done.
     * `cache` (an object the caller keeps for one project and issue type) remembers the transition that worked, so the
     * next issue is closed with one call instead of two.
     */
    async moveToDone(issue, { resolution = 'Duplicate', hint = null, cache = null } = {}) {
      const post = async (t, withResolution) => {
        const body = { transition: { id: t.id } };
        if (withResolution) body.fields = { resolution: { name: resolution } };
        const res = await send(route`/rest/api/3/issue/${issue}/transitions`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
        if (RETRYABLE.includes(res.status)) throw new JiraError(`Jira answered ${res.status}`, res.status, null);
        return res.ok;
      };
      const tryTransition = async (t) => {
        const wantsResolution = !!(t.fields && t.fields.resolution);
        if (wantsResolution && (await post(t, true))) return { resolution: true };
        // The screen may not accept that resolution; close with the default one.
        if (await post(t, false)) return { resolution: false };
        return null;
      };
      if (cache && cache.transition) {
        const t = cache.transition;
        const done = (t.resolution && (await post(t, true))) || (await post(t, false));
        if (done) return { id: t.id, name: t.name, hint };
        cache.transition = null; // the workflow differs for this issue: look it up
      }
      const res = await readJson(await call(route`/rest/api/3/issue/${issue}/transitions?expand=transitions.fields`));
      const options = (res.transitions || []).filter((t) => t.to && t.to.statusCategory && t.to.statusCategory.key === 'done');
      if (!options.length) {
        const current = await readJson(await call(route`/rest/api/3/issue/${issue}?fields=status`));
        if (current.fields.status.statusCategory.key === 'done') return null;
        throw new JiraError('No transition leads to a done status', 409, null);
      }
      const rank = (t) => (/duplicate/i.test(t.name) ? 0 : /^(done|closed|resolved|close issue)$/i.test(t.name) ? 1 : 2);
      options.sort((a, b) => rank(a) - rank(b));
      for (const t of options) {
        const used = await tryTransition(t);
        if (used) {
          if (cache) cache.transition = { id: t.id, name: t.name, resolution: used.resolution };
          return { id: t.id, name: t.name, hint };
        }
      }
      throw new JiraError('Every transition to done was refused', 409, null);
    },

    /** Reopens a closed issue through a transition that leads out of the done category. Returns the transition used, or null when it is not closed. */
    async reopen(issue) {
      const res = await readJson(await call(route`/rest/api/3/issue/${issue}/transitions`));
      const options = (res.transitions || []).filter((t) => t.to && t.to.statusCategory && t.to.statusCategory.key !== 'done');
      if (!options.length) return null;
      const rank = (t) => (/re-?open/i.test(t.name) ? 0 : /^(to do|open|backlog)$/i.test(t.name) ? 1 : 2);
      options.sort((a, b) => rank(a) - rank(b));
      await call(route`/rest/api/3/issue/${issue}/transitions`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ transition: { id: options[0].id } }) });
      return { id: options[0].id, name: options[0].name };
    },

    /** The Duplicate link type, whatever it is called on this site. Read once and remembered for ten minutes. */
    async duplicateLinkType() {
      if (linkTypeCache && clock() - linkTypeCache.at < 600000) return linkTypeCache.type;
      const res = await readJson(await call(route`/rest/api/3/issueLinkType`));
      const t = (res.issueLinkTypes || []).find((x) => x.name === 'Duplicate') || (res.issueLinkTypes || []).find((x) => /duplicate/i.test(x.name));
      if (!t) throw new JiraError('This site has no Duplicate link type', 404, null);
      linkTypeCache = { type: t, at: clock() };
      return t;
    },

    async linksOf(issue) {
      const res = await readJson(await call(route`/rest/api/3/issue/${issue}?fields=issuelinks`));
      return (res.fields.issuelinks || []).map(mapLink);
    },

    async addLink(typeName, inward, outward) {
      await call(route`/rest/api/3/issueLink`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ type: { name: typeName }, inwardIssue: { key: inward }, outwardIssue: { key: outward } }) });
    },
    async removeLink(id) {
      await call(route`/rest/api/3/issueLink/${id}`, { method: 'DELETE' });
    },

    /** Display names for account ids (people the viewer is allowed to see). One read per person. */
    async people(accountIds) {
      const out = {};
      await pool(accountIds, 8, async (id) => {
        const res = await call(route`/rest/api/3/user?accountId=${id}`, {}, { allow: [400, 403, 404] });
        if (res.ok) { const u = await readJson(res); if (u && u.displayName) out[id] = u.displayName; }
      });
      return out;
    },
  };
}

const mapLink = (l) => ({
  id: l.id,
  type: l.type && l.type.name,
  symmetric: !!(l.type && l.type.inward && l.type.inward === l.type.outward),
  direction: l.outwardIssue ? 'outward' : 'inward',
  key: (l.outwardIssue || l.inwardIssue).key,
});

module.exports = { createJira, JiraError, adf, mapLink, retryAfterMs, RETRYABLE };
