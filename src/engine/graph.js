'use strict';
// Teamwork Graph: what Headcount counted, published so other Atlassian tools can read it.
// Each idea is one conversation (a channel named for the idea, tied to the Jira issue); each counted request is one message
// inside it, tied to the idea's issue too. The people behind a request are counted in the message text, never listed.
//
// Two ways in, because only some code can reach the graph:
//  - the UI and Recover run in the Jira installation that owns the connector, so they write straight to the graph;
//  - a Rovo action may run elsewhere, so it leaves a plain comment on the request ("Headcount counted ...") and the
//    comment trigger in Jira reads that visible text and writes the same objects.

const CONNECTION_KEY = 'connectionId';
const BATCH = 50;
const EVERYONE = [{ accessControls: [{ principals: [{ type: 'EVERYONE' }] }] }];
const BASE_URL = 'https://headcount.example/demand';

const NOT_CONNECTED = {
  ok: false,
  code: 'not-connected',
  message: 'The Teamwork Graph is not connected yet. A Jira admin can press Connect for Headcount in Atlassian Administration, under Connected apps. Counts are kept either way.',
};

const ideaObjectId = (idea) => `hc-idea-${idea}`;
const requestObjectId = (idea, request) => `hc-req-${idea}-${request}`;

/** The idea's conversation. */
function ideaObject({ idea, title, people, now, sequence }) {
  return {
    schemaVersion: '2.0', id: ideaObjectId(idea), updateSequenceNumber: sequence,
    displayName: `Counted demand for ${idea}${title ? `: ${title}` : ''}`.slice(0, 250),
    description: `${idea}${title ? ` ${title}` : ''}: ${people} ${people === 1 ? 'person asks' : 'people ask'} for it, as counted by Headcount.`.slice(0, 1000),
    url: `${BASE_URL}/${idea}`, createdAt: now, lastUpdatedAt: now,
    permissions: EVERYONE,
    associations: { lastUpdatedAt: now, updateSequenceNumber: sequence, set: [{ associationType: 'issueIdOrKeys', values: [idea] }] },
    'atlassian:conversation': { type: 'channel', membershipType: 'public', workspace: 'Headcount', topic: 'Counted demand', members: [{ externalId: 'headcount-app' }] },
  };
}

/** One counted request, inside its idea's conversation. */
function requestObject({ idea, request, title, url, people, now, sequence }) {
  return {
    schemaVersion: '2.0', id: requestObjectId(idea, request), updateSequenceNumber: sequence,
    displayName: `Request ${request}${title ? `: ${title}` : ''}`.slice(0, 250),
    description: `${request}${title ? ` ${title}` : ''}: counted toward ${idea} by Headcount, ${people} ${people === 1 ? 'person' : 'people'}.`.slice(0, 1000),
    url: url || `${BASE_URL}/${idea}/${request}`, createdAt: now, lastUpdatedAt: now,
    containerKey: { type: 'atlassian:conversation', value: { entityId: ideaObjectId(idea) } },
    permissions: EVERYONE,
    associations: { lastUpdatedAt: now, updateSequenceNumber: sequence, set: [{ associationType: 'issueIdOrKeys', values: [idea, request] }] },
    'atlassian:message': { hidden: false, isPinned: false },
  };
}

/**
 * The objects for a list of ideas: [{ idea, title, people, requests: [{ key, title, url, people }] }].
 * Conversations come before their messages, so a batch never holds a message ahead of its container.
 */
function buildObjects(items, now, sequence = Date.now()) {
  const ideas = []; const requests = [];
  for (const it of items) {
    ideas.push(ideaObject({ idea: it.idea, title: it.title, people: it.people, now, sequence }));
    for (const r of it.requests || []) requests.push(requestObject({ idea: it.idea, request: r.key, title: r.title, url: r.url, people: r.people || 0, now, sequence }));
  }
  return [...ideas, ...requests];
}

/** The comment a Rovo action leaves on a request. The trigger reads this exact text back. */
function commentText({ idea, title, people }) {
  return `Headcount counted this request toward ${idea} (${String(title || '').replace(/[()\n]/g, ' ').trim()}): ${people} ${people === 1 ? 'person asks' : 'people ask'} for it now.`;
}
const COMMENT_PATTERN = /Headcount counted this request toward ([A-Z][A-Z0-9]+-\d+) \(([^)]*)\): (\d+) (?:person asks|people ask) for it now\./;

/** Plain text of a comment body, which Jira sends as a document or as a string. */
function flatten(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.text) return node.text;
  return (node.content || []).map(flatten).join(' ');
}

/** Reads the visible comment text back. Returns null for any comment that is not one of ours. */
function parseComment(body) {
  const m = COMMENT_PATTERN.exec(flatten(body).replace(/\s+/g, ' '));
  if (!m) return null;
  return { idea: m[1], title: m[2].trim(), people: Number(m[3]) };
}

/**
 * @param {{ graph: { setObjects: Function }, kv: { get: Function, set: Function, delete: Function }, now?: () => string }} deps
 */
function createGraph({ graph, kv, now = () => new Date().toISOString() }) {
  return {
    /** Called by the platform when an admin connects or removes the connector. */
    async onConnectionChange(request) {
      const { action, connectionId } = request || {};
      if (action === 'DELETED') { await kv.delete(CONNECTION_KEY); return { connected: false }; }
      if (connectionId) await kv.set(CONNECTION_KEY, connectionId);
      return { connected: !!connectionId };
    },
    /**
     * A comment was added in Jira. When it is the note Headcount leaves after a Rovo approval, read its visible text and write the
     * same objects the screens write. `readComment(issueKey, commentId)` fetches the body when the event did not carry it.
     */
    async fromComment(event, readComment) {
      const issueKey = event && event.issue && event.issue.key;
      const commentId = event && event.comment && event.comment.id;
      if (!issueKey || !commentId) return { handled: false };
      let counted = parseComment(event.comment.body);
      if (!counted && readComment) counted = parseComment(await readComment(issueKey, commentId));
      if (!counted) return { handled: false };
      const result = await this.publish([{ idea: counted.idea, title: counted.title, people: counted.people, requests: [{ key: issueKey, title: null, url: null, people: 0 }] }]);
      return { handled: true, ok: result.ok, code: result.code || null, idea: counted.idea };
    },
    async connected() { return !!(await kv.get(CONNECTION_KEY)); },
    /**
     * Writes the objects for the given ideas. Stops writing before `deadline` (epoch ms) and says how far it got.
     * Never throws: a graph that is down or not connected must not stop a count.
     */
    async publish(items, { deadline = Infinity } = {}) {
      const connectionId = await kv.get(CONNECTION_KEY);
      if (!connectionId) return NOT_CONNECTED;
      const objects = buildObjects(items, now());
      let written = 0; const rejected = [];
      try {
        for (let s = 0; s < objects.length; s += BATCH) {
          if (Date.now() > deadline) return { ok: true, partial: true, written, total: objects.length, rejected };
          const part = objects.slice(s, s + BATCH);
          const r = await graph.setObjects({ connectionId, objects: part });
          if (!r || r.success === false) return { ok: false, code: 'graph-refused', message: 'The Teamwork Graph did not accept the update. Counts are kept; it will be sent again at the next Recover.', written, total: objects.length, detail: String((r && r.error) || '').slice(0, 200) };
          written += part.length - ((r.results && r.results.rejected && r.results.rejected.length) || 0);
          if (r.results && r.results.rejected) rejected.push(...r.results.rejected.slice(0, 5));
        }
      } catch (e) {
        return { ok: false, code: 'graph-failed', message: 'The Teamwork Graph could not be reached. Counts are kept; it will be sent again at the next Recover.', written, total: objects.length, detail: String(e && e.message).slice(0, 200) };
      }
      return { ok: true, written, total: objects.length, rejected };
    },
  };
}

module.exports = { createGraph, buildObjects, commentText, parseComment, ideaObject, requestObject, NOT_CONNECTED, CONNECTION_KEY, BATCH };
