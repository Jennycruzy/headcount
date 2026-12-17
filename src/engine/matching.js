'use strict';
// Builds the matcher index for a project: the sample from the bundled vectors, or the ideas of a real project
// from vectors this app stored for them.
const { words } = require('../matcher/bm25');
const { createIndex, embedIdeas } = require('../matcher/matcher');
const { packVector, unpackVector } = require('../matcher/vectors');
const { buildSampleIndex } = require('../sample');
const { HeadcountError } = require('./codes');
const { adfText } = require('./text');
const { SOURCE_PROPERTY } = require('./counting');
const { ideaJql, compile } = require('./config');

const SAMPLE_LABEL = 'sample';

/** The index for a project. `settings.mode` is 'sample' or 'own'. */
async function getIndex({ store, snapshot, vectors, project }) {
  const settings = (await store.get('settings', `project:${project}`)) || {};
  let index;
  if (settings.mode === 'sample') {
    const keyMap = new Map((await store.list('sample_map')).filter((e) => e.value.project === project && e.value.kind === 'idea').map((e) => [e.id, e.value.jira]));
    if (!keyMap.size) throw new HeadcountError('H004', project);
    index = buildSampleIndex(snapshot, vectors, keyMap);
  } else {
    const entries = (await store.list('idea_vec', `${project}:`)).map((e) => e.value);
    if (!entries.length) throw new HeadcountError('H004', project);
    index = createIndex(entries.map(docFromEntry));
  }
  // New ideas made from the queue, and requests approved onto ideas, sharpen the matcher.
  const byKey = new Map(index.docs.map((d) => [d.key, d]));
  for (const e of await store.list('idea_extra', `${project}:`)) {
    if (!byKey.has(e.value.key)) {
      const doc = { id: e.value.key, key: e.value.key, title: e.value.title, baseText: e.value.title, linkedMeta: [], titleVec: unpackVector(e.value.vec), titleDescriptionVec: null, linkedVecs: [], words: words(e.value.title) };
      index.docs.push(doc);
      byKey.set(doc.key, doc);
    }
  }
  const extra = await store.list('link_vec', `${project}:`);
  for (const e of extra) {
    const doc = byKey.get(e.value.idea);
    if (!doc) continue;
    doc.linkedVecs.push(unpackVector(e.value.vec));
    doc.linkedMeta.push({ key: e.value.request, title: e.value.title });
    doc.words = [...doc.words, ...words(e.value.title)];
  }
  // An idea merged into another is no longer proposed or listed.
  const hidden = new Set((await store.list('merged', `${project}:`)).map((e) => e.value.idea));
  return createIndex(hidden.size ? index.docs.filter((d) => !hidden.has(d.key)) : index.docs);
}

const entryOf = (doc, project) => ({
  key: doc.key, project, title: doc.title, baseText: doc.baseText,
  titleVec: packVector(doc.titleVec),
  tdVec: doc.titleDescriptionVec ? packVector(doc.titleDescriptionVec) : null,
  linked: doc.linkedMeta.map((m, i) => ({ key: m.key, title: m.title, vec: packVector(doc.linkedVecs[i]) })),
});

function docFromEntry(e) {
  return {
    id: e.key, key: e.key, title: e.title, baseText: e.baseText,
    linkedMeta: e.linked.map((l) => ({ key: l.key, title: l.title })),
    titleVec: unpackVector(e.titleVec),
    titleDescriptionVec: e.tdVec ? unpackVector(e.tdVec) : null,
    linkedVecs: e.linked.map((l) => unpackVector(l.vec)),
    words: words([e.baseText, ...e.linked.map((l) => l.title)].join(' ')),
  };
}

/**
 * Reads the ideas of a real project, embeds them and stores their vectors. Safe to run again: it embeds only
 * ideas whose text changed. Returns how many ideas are indexed.
 */
async function indexIdeas({ jira, store, embedder, project, config = null, now = () => Date.now(), budgetMs = 200000 }) {
  const started = now();
  const jql = `project = "${project}" AND statusCategory != Done AND ${ideaJql(config)}`;
  const rules = compile(config);
  const evidence = (l) => (rules ? rules.isLinkType(l.type.name) : /duplicate|evidence/i.test(l.type.name));
  const { issues } = await jira.search({ jql, fields: ['summary', 'description', 'issuelinks', 'labels'], properties: [SOURCE_PROPERTY] });
  if (!issues.length) throw new HeadcountError('H004', project);
  const ideas = issues.map((i) => ({
    id: i.key, key: i.key, title: i.fields.summary,
    description: adfText(i.fields.description),
    // A request that "duplicates" the idea shows up on the idea as the inward issue; "relates to" shows on either side.
    linked: (i.fields.issuelinks || []).filter((l) => l && l.type && evidence(l)).map((l) => ({ l, other: l.inwardIssue || (l.type.inward === l.type.outward ? l.outwardIssue : null) })).filter((x) => x.other && x.other.fields).map((x) => ({ key: x.other.key, title: x.other.fields.summary })),
  }));
  let done = 0;
  for (let s = 0; s < ideas.length; s += 40) {
    if (now() - started > budgetMs) return { indexed: done, total: ideas.length, finished: false };
    const batch = ideas.slice(s, s + 40);
    const docs = await embedIdeas(batch.map((i) => ({ id: i.id, key: i.key, title: i.title, description: i.description, linkedRequestTitles: i.linked.map((l) => l.title) })), embedder);
    for (let n = 0; n < docs.length; n++) {
      const d = docs[n];
      d.baseText = [batch[n].title, batch[n].description.slice(0, 300)].join(' ');
      d.linkedMeta = batch[n].linked;
      d.linkedVecs = d.linkedVecs.slice(0, batch[n].linked.length);
      await store.set('idea_vec', `${project}:${d.key}`, entryOf(d, project));
    }
    done += docs.length;
  }
  return { indexed: done, total: ideas.length, finished: true };
}

module.exports = { getIndex, indexIdeas, SAMPLE_LABEL };
