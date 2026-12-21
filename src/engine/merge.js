'use strict';
// Merging two ideas that ask the same thing. The person picks the idea to keep. Every request that was linked to the other idea
// is linked to the kept one instead, the people behind them are counted on the kept idea (once each), the other idea gets a
// "duplicates" link to the kept one, and it is closed only if the person says so. Everything is recorded so Undo puts it all back.
const { HeadcountError } = require('./codes');
const { pool, chunks } = require('./pool');
const { SOURCE_PROPERTY, toIssue, addRequest, toRecord } = require('./counting');
const { writeLink } = require('./links');
const { readIssues, countProject } = require('./recover');
const { loadRecord, writeCountProperty } = require('./morning');
const { compile } = require('./config');

const MAX_MOVES = 200; // a merge runs inside one 25 second call: two Jira writes per request
const FIELDS = ['summary', 'status', 'resolution', 'labels', 'issuelinks', 'issuetype', 'reporter', 'votes', 'comment', 'created'];
const keyOk = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;

const refuse = (code, message, extra = {}) => ({ ok: false, code, message, ...extra });
const one = async (jira, key) => {
  const { issues } = await jira.search({ jql: `key = "${key}"`, fields: FIELDS, properties: [SOURCE_PROPERTY] });
  return issues[0] || null;
};

/** Which two ideas, checked: both exist, both are open ideas, and they are not the same one. */
async function readPair({ jira, keep, other, config }) {
  const k = String(keep || '').trim().toUpperCase();
  const o = String(other || '').trim().toUpperCase();
  if (!keyOk.test(k) || !keyOk.test(o)) return refuse('merge-keys', 'Give the key of the idea to keep and the key of the idea to merge into it, for example HC-4 and HC-9.');
  if (k === o) return refuse('merge-same', 'Pick two different ideas. An idea cannot be merged into itself.');
  const [keepRaw, otherRaw] = [await one(jira, k), await one(jira, o)];
  if (!keepRaw || !otherRaw) return refuse('merge-unknown', `There is no idea ${!keepRaw ? k : o} on this site.`);
  const keepIssue = toIssue(keepRaw, { config });
  const otherIssue = toIssue(otherRaw, { config });
  if (!keepIssue.isIdea || !otherIssue.isIdea) return refuse('merge-not-idea', `${!keepIssue.isIdea ? k : o} is not one of the ideas Headcount counts. Merge works on ideas only.`);
  if (keepIssue.done) return refuse('merge-closed', `${k} is closed, so it cannot be the idea to keep. Keep the open one.`);
  return { ok: true, k, o, keepRaw, otherRaw, keepIssue, otherIssue };
}

/** What the merge would move, read from Jira. Writes nothing. */
async function plan({ jira, store, keep, other, config = null, now }) {
  const pair = await readPair({ jira, keep, other, config });
  if (!pair.ok) return pair;
  const { k, o, keepIssue, otherIssue, keepRaw, otherRaw } = pair;
  const rules = compile(config);
  const counted = (l) => (rules ? rules.isLinkType(l.type) : /duplicate|evidence|relates/i.test(l.type || ''));
  const keepLinks = keepIssue.links;
  const onKeep = new Set(keepLinks.filter(counted).map((l) => l.key));
  // The requests that point at the other idea: the other idea's links where the request holds the verb, or the verb reads the same both ways.
  const moves = otherIssue.links.filter((l) => counted(l) && l.key !== k && (l.symmetric || l.direction === 'inward')).map((l) => ({ request: l.key, linkId: l.id, type: l.type, symmetric: !!l.symmetric, alsoOnKeep: onKeep.has(l.key) }));
  const seen = new Set();
  const unique = moves.filter((m) => (seen.has(m.request) ? false : seen.add(m.request)));
  // Ideas linked to the other idea are not requests; they stay where they are.
  const issues = new Map();
  for (const part of chunks(unique.map((m) => m.request), 50)) {
    const { issues: raw } = await jira.search({ jql: `key in (${part.map((x) => `"${x}"`).join(',')})`, fields: FIELDS, properties: [SOURCE_PROPERTY] });
    for (const r of raw) issues.set(r.key, toIssue(r, { config }));
  }
  const requests = unique.filter((m) => issues.has(m.request) && !issues.get(m.request).isIdea).map((m) => ({ ...m, title: issues.get(m.request).summary, issue: issues.get(m.request) }));
  const keepRecord = await loadRecord(store, jira, k, now(), config);
  const otherRecord = await store.get('idea_count', o);
  const alreadyDuplicate = otherIssue.links.some((l) => l.key === k && /duplicate/i.test(l.type || '') && l.direction === 'outward');
  // The count after the merge: the kept idea's record plus every moved request and the other idea's own people, each person once.
  let after = keepRecord;
  for (const r of requests) after = addRequest(after, r.issue, now());
  after = addRequest(after, { ...otherIssue }, now());
  return {
    ok: true, keep: { key: k, title: keepIssue.summary, people: keepRecord.people.length }, other: { key: o, title: otherIssue.summary, people: otherRecord ? otherRecord.people.length : otherIssue.people.length, own: otherIssue.people.length },
    requests, keepRecord, otherRecord: otherRecord || null, after, alreadyDuplicate, tooMany: requests.length > MAX_MOVES,
    k, o, keepIssue, otherIssue,
  };
}

/** The confirm screen: exactly what will move. No Jira writes. */
async function preview(args) {
  const p = await plan(args);
  if (!p.ok) return p;
  if (p.tooMany) return refuse('merge-too-many', `${p.other.key} has ${p.requests.length} linked requests. Merge handles ${MAX_MOVES} at a time; link some of them to ${p.keep.key} first, or merge a smaller idea.`);
  const peopleBefore = p.keepRecord.people.length;
  return {
    ok: true,
    keep: p.keep, other: p.other,
    moves: p.requests.map((r) => ({ request: r.request, title: r.title, type: r.type, alsoOnKeep: r.alsoOnKeep, people: r.issue.people.length, closed: r.issue.done })),
    link: p.alreadyDuplicate ? null : { from: p.other.key, to: p.keep.key, type: 'Duplicate', says: `${p.other.key} duplicates ${p.keep.key}` },
    peopleBefore, peopleAfter: p.after.people.length, peopleGained: p.after.people.length - peopleBefore,
    requestsAfter: p.after.requests.length,
    closeNote: `${p.other.key} stays open unless you tick "Close ${p.other.key}". It is hidden from the ranking and from matches either way.`,
  };
}

/** Does the merge. `userJira` writes the links and the close as the person; `jira` writes the counts. */
async function merge({ jira, userJira, store, keep, other, close = false, by, config = null, now = () => new Date().toISOString() }) {
  const p = await plan({ jira, store, keep, other, config, now });
  if (!p.ok) return p;
  if (p.tooMany) return refuse('merge-too-many', `${p.other.key} has ${p.requests.length} linked requests. Merge handles ${MAX_MOVES} at a time.`);
  const at = now();
  const approval = { by, at, via: 'merge' };
  const undoId = `${p.o}:${p.k}:${at}`;
  const orientation = { known: false, flipped: false };
  const moved = [];
  const failures = [];
  // 1. Each request: link it to the kept idea, then take the old link off. A failure on one request leaves that request where it was.
  const work = async (r) => {
    try {
      let created = null;
      if (!r.alsoOnKeep) {
        const typeName = r.type;
        // The first write on a site is read back to learn which way it reads; the rest follow it.
        const link = await writeLink({ jira: userJira, requestKey: r.request, ideaKey: p.k, approval, typeName, orientation, recheck: false });
        created = link;
      }
      await userJira.removeLink(r.linkId);
      moved.push({ request: r.request, type: r.type, oldLinkId: r.linkId, newLinkId: created ? created.id : null, alreadyOnKeep: r.alsoOnKeep, symmetric: r.symmetric });
    } catch (e) { failures.push({ request: r.request, message: String(e && e.message).slice(0, 160) }); }
  };
  // The first request goes alone: its link is read back to learn which way this site reads links, and the rest follow it.
  if (p.requests.length) { await work(p.requests[0]); await pool(p.requests.slice(1), 6, work); }
  // 2. The other idea "duplicates" the kept one.
  let otherLink = null;
  if (!p.alreadyDuplicate) {
    try { otherLink = await writeLink({ jira: userJira, requestKey: p.o, ideaKey: p.k, approval, typeName: (await userJira.duplicateLinkType()).name }); } catch (e) { failures.push({ request: p.o, message: String(e && e.message).slice(0, 160) }); }
  }
  // 3. Close it only when asked.
  let closed = null;
  if (close) {
    try { closed = await userJira.moveToDone(p.o, { resolution: 'Duplicate' }); closed = closed || { already: true }; } catch (e) { failures.push({ request: p.o, message: `Could not close ${p.o}: ${String(e && e.message).slice(0, 120)}` }); }
  }
  // 4. Counts: the kept idea takes the moved requests and the other idea's people; the other idea is no longer ranked.
  const movedKeys = new Set(moved.map((m) => m.request));
  let after = p.keepRecord;
  for (const r of p.requests) if (movedKeys.has(r.request)) after = addRequest(after, r.issue, at);
  after = addRequest(after, { ...p.otherIssue, done: p.otherIssue.done || !!closed }, at);
  await store.set('idea_count', p.k, after);
  await store.delete('idea_count', p.o);
  const project = p.k.split('-')[0];
  await store.set('merged', `${project}:${p.o}`, { idea: p.o, into: p.k, at, by, undoId });
  await store.set('merge_undo', undoId, { id: undoId, keep: p.k, other: p.o, project, by, at, moved, otherLink: otherLink ? { id: otherLink.id } : null, closed: !!(closed && !closed.already), before: { keep: p.keepRecord, other: p.otherRecord }, after });
  const saved = await writeCountProperty(jira, after);
  return { ok: true, keep: p.k, other: p.o, moved: moved.length, peopleBefore: p.keepRecord.people.length, people: after.people.length, closed: !!closed, undoId, failures, ...(saved ? {} : { code: 'H003' }) };
}

/** Undo: the links go back where they were, the other idea reopens if it was closed, and both counts return. */
async function undoMerge({ jira, userJira, store, undoId, config = null, now = () => new Date().toISOString() }) {
  const u = await store.get('merge_undo', undoId);
  if (!u) return refuse('nothing-to-undo', 'There is nothing to undo for that merge. It may already have been undone.');
  const failures = [];
  const step = async (label, fn) => { try { await fn(); } catch (e) { failures.push({ step: label, message: String(e && e.message).slice(0, 160) }); } };
  if (u.closed) await step('reopen', () => userJira.reopen(u.other));
  if (u.otherLink && u.otherLink.id) await step('link', () => userJira.removeLink(u.otherLink.id));

  const approval = { by: u.by, at: now(), via: 'undo merge' };
  await pool(u.moved, 6, async (m) => step(m.request, async () => {
    // Put the old link back first, then take the new one off.
    await writeLink({ jira: userJira, requestKey: m.request, ideaKey: u.other, approval, typeName: m.type, recheck: true });
    if (m.newLinkId) await userJira.removeLink(m.newLinkId);
    else if (!m.alreadyOnKeep) for (const l of await userJira.linksOf(m.request)) if (l.key === u.keep && l.type === m.type) await userJira.removeLink(l.id);
  }));
  const current = await store.get('idea_count', u.keep);
  let keepNow = u.before.keep;
  if (!(current && JSON.stringify(current) === JSON.stringify(u.after))) {
    const { issues } = await readIssues({ jira, projects: [u.project], config });
    const recount = countProject(issues, now()).records;
    keepNow = recount.find((r) => r.idea === u.keep) || u.before.keep;
    const otherNow = recount.find((r) => r.idea === u.other);
    if (otherNow) u.before.other = otherNow;
  }
  await store.set('idea_count', u.keep, keepNow);
  if (u.before.other) await store.set('idea_count', u.other, u.before.other);
  await store.delete('merged', `${u.project}:${u.other}`);
  await store.delete('merge_undo', undoId);
  await store.set('undo_log', undoId, { id: undoId, idea: u.keep, request: u.other, at: now(), merge: true });
  await writeCountProperty(jira, keepNow);
  if (u.before.other) await writeCountProperty(jira, u.before.other);
  return { ok: true, keep: u.keep, other: u.other, people: keepNow.people.length, restored: u.moved.length, failures };
}

module.exports = { preview, merge, undoMerge, MAX_MOVES };
