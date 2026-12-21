'use strict';
// Storage: Forge key-value storage with one prefix per entity (match, idea_count, recover_run, selftest_run, settings, ...).

const ENTITIES = ['match', 'idea_count', 'recover_run', 'selftest_run', 'weekly_page', 'settings'];
const key = (entity, id) => `${entity}:${id}`;

/** @param {{get:Function,set:Function,delete:Function,query:Function}} kvs @param {{beginsWith:Function}} where */
function createStore(kvs, where) {
  return {
    get: (entity, id) => kvs.get(key(entity, id)),
    set: (entity, id, value) => kvs.set(key(entity, id), value),
    delete: (entity, id) => kvs.delete(key(entity, id)),
    /** Writes only if the key is new. True for the one caller that wrote it. */
    async claim(entity, id, value) {
      try { await kvs.set(key(entity, id), value, { keyPolicy: 'FAIL_IF_EXISTS' }); return true; } catch (e) { return false; }
    },
    /** Every value of an entity, in key order. */
    async list(entity, prefix = '') {
      const out = [];
      let cursor;
      for (;;) {
        let q = kvs.query().where('key', where.beginsWith(key(entity, prefix))).limit(100);
        if (cursor) q = q.cursor(cursor);
        const page = await q.getMany();
        for (const r of page.results) out.push({ id: r.key.slice(entity.length + 1), value: r.value });
        cursor = page.nextCursor;
        if (!cursor) return out;
      }
    },
  };
}

/** An in-memory store with the same surface: for tests, and for answers read from Jira alone. */
function createMemoryStore() {
  const data = new Map();
  return {
    data,
    get: async (entity, id) => (data.has(key(entity, id)) ? JSON.parse(data.get(key(entity, id))) : undefined),
    set: async (entity, id, value) => { data.set(key(entity, id), JSON.stringify(value)); },
    delete: async (entity, id) => { data.delete(key(entity, id)); },
    claim: async (entity, id, value) => { if (data.has(key(entity, id))) return false; data.set(key(entity, id), JSON.stringify(value)); return true; },
    list: async (entity, prefix = '') => [...data.keys()].filter((k) => k.startsWith(key(entity, prefix))).sort().map((k) => ({ id: k.slice(entity.length + 1), value: JSON.parse(data.get(k)) })),
  };
}

module.exports = { createStore, createMemoryStore, ENTITIES };
