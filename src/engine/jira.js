'use strict';
// The Jira calls the app makes, in one place. `request(route, init)` is injected: in Forge it is
// api.asApp().requestJira or api.asUser().requestJira; in tests it is an in-memory Jira.
const { HeadcountError } = require('./codes');
const { pool } = require('./pool');

const JSON_HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json' };
const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

class JiraError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body; }
}

/** @param {(route: any, init?: any) => Promise<Response>} request @param {Function} route the Forge route template tag */
function createJira(request, route) {
  async function call(r, init, { allow = [] } = {}) {
    const res = await request(r, init);
    if (res.ok || allow.includes(res.status)) return res;
    let body = null;
    try { body = await res.json(); } catch (e) { /* no body */ }
    throw new JiraError(`Jira answered ${res.status}`, res.status, body);
  }
  const post = (r, body) => call(r, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  const readJson = async (res) => { const t = await res.text(); return t ? JSON.parse(t) : null; };

  return {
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

    async setProperty(issue, name, value) {
      await call(route`/rest/api/3/issue/${issue}/properties/${name}`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(value) });
    },
    async getProperty(issue, name) {
      const res = await call(route`/rest/api/3/issue/${issue}/properties/${name}`, {}, { allow: [404] });
      if (res.status === 404) return null;
      return (await readJson(res)).value;
    },

    /** Moves an issue to a status in the "done" category. Returns the transition used, or null when already done. */
    async moveToDone(issue, { resolution = 'Duplicate', hint = null } = {}) {
      const tryTransition = async (t) => {
        const body = { transition: { id: t.id } };
        const wantsResolution = t.fields && t.fields.resolution;
        if (wantsResolution) body.fields = { resolution: { name: resolution } };
        let res = await request(route`/rest/api/3/issue/${issue}/transitions`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
        if (!res.ok && body.fields) {
          // The screen may not accept that resolution; close with the default one.
          res = await request(route`/rest/api/3/issue/${issue}/transitions`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ transition: { id: t.id } }) });
        }
        return res.ok;
      };
      const res = await readJson(await call(route`/rest/api/3/issue/${issue}/transitions?expand=transitions.fields`));
      const options = (res.transitions || []).filter((t) => t.to && t.to.statusCategory && t.to.statusCategory.key === 'done');
      if (!options.length) {
        const current = await readJson(await call(route`/rest/api/3/issue/${issue}?fields=status`));
        if (current.fields.status.statusCategory.key === 'done') return null;
        throw new JiraError('No transition leads to a done status', 409, null);
      }
      const rank = (t) => (/duplicate/i.test(t.name) ? 0 : /^(done|closed|resolved|close issue)$/i.test(t.name) ? 1 : 2);
      options.sort((a, b) => rank(a) - rank(b));
      for (const t of options) if (await tryTransition(t)) return { id: t.id, name: t.name, hint };
      throw new JiraError('Every transition to done was refused', 409, null);
    },

    /** The Duplicate link type, whatever it is called on this site. */
    async duplicateLinkType() {
      const res = await readJson(await call(route`/rest/api/3/issueLinkType`));
      const t = (res.issueLinkTypes || []).find((x) => x.name === 'Duplicate') || (res.issueLinkTypes || []).find((x) => /duplicate/i.test(x.name));
      if (!t) throw new JiraError('This site has no Duplicate link type', 404, null);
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
  direction: l.outwardIssue ? 'outward' : 'inward',
  key: (l.outwardIssue || l.inwardIssue).key,
});

module.exports = { createJira, JiraError, adf, mapLink };
