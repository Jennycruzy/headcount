'use strict';
// Personal data: Headcount keeps Atlassian account ids so one person counts once. Names are never stored.
// Once a week every stored id is reported to Atlassian, and the id of a closed account is erased.
const crypto = require('crypto');

// Every stored entity that can hold an account id: the counts, the copies kept for undo, and who approved what.
const HOLDERS = ['idea_count', 'undo', 'merge_undo', 'merged', 'match', 'settings'];
const ID_LISTS = new Set(['people']);
const ID_FIELDS = new Set(['by']);
const SAMPLE_HASH = /^[0-9a-f]{12}$/; // a person in the public sample: already a hash, not an account
const NOT_ACCOUNTS = new Set(['unknown', 'rovo']);
const ERASED = 'erased:';

const isAccountId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 128 && !SAMPLE_HASH.test(id) && !NOT_ACCOUNTS.has(id) && !id.startsWith(ERASED);

/** A copy of `value` with every account id passed through `change`. Other text is left alone. */
function mapIds(value, change) {
  if (Array.isArray(value)) return value.map((v) => mapIds(v, change));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => {
    if (ID_LISTS.has(k) && Array.isArray(v)) return [k, v.map((id) => (isAccountId(id) ? change(id) : id)).sort()];
    if (ID_FIELDS.has(k) && isAccountId(v)) return [k, change(v)];
    return [k, mapIds(v, change)];
  }));
}

/** Every stored account id with the latest time its data was read: [{ accountId, updatedAt }]. */
async function storedAccounts(store, now) {
  const seen = new Map();
  for (const entity of HOLDERS) {
    for (const { value } of await store.list(entity)) {
      const at = (value && (value.updated || value.at || value.decidedAt || value.startedAt)) || now();
      mapIds(value, (id) => { if (!seen.has(id) || seen.get(id) < at) seen.set(id, at); return id; });
    }
  }
  return [...seen].map(([accountId, updatedAt]) => ({ accountId, updatedAt })).sort((a, b) => (a.accountId < b.accountId ? -1 : 1));
}

/** Replaces closed accounts everywhere with a random mark, so the count stays right and nothing points to the person. */
async function eraseAccounts(store, ids) {
  const marks = new Map(ids.map((id) => [id, ERASED + crypto.randomBytes(9).toString('hex')]));
  let records = 0;
  for (const entity of HOLDERS) {
    for (const { id, value } of await store.list(entity)) {
      let touched = false;
      const next = mapIds(value, (a) => { if (!marks.has(a)) return a; touched = true; return marks.get(a); });
      if (touched) { await store.set(entity, id, next); records += 1; }
    }
  }
  return records;
}

/** The weekly job. `report` is Atlassian's personal data reporting call: accounts in, the closed or updated ones out. */
async function reportPersonalData({ store, report, now = () => new Date().toISOString() }) {
  const accounts = await storedAccounts(store, now);
  if (!accounts.length) return { reported: 0, erased: 0, records: 0 };
  const answers = (await report(accounts)) || [];
  // "updated" needs no action: names are read from Jira each time they are shown.
  const closed = answers.filter((a) => a && a.status === 'closed').map((a) => a.accountId);
  const records = closed.length ? await eraseAccounts(store, closed) : 0;
  return { reported: accounts.length, erased: closed.length, records };
}

module.exports = { reportPersonalData, storedAccounts, eraseAccounts, isAccountId, ERASED, HOLDERS };
