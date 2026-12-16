'use strict';
// The weekly page: "Demand this week", written to the Confluence space an admin picks in settings. Plain text.

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** ISO week label and the Monday that starts it, for a date. */
function weekOf(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  const monday = new Date(d.getTime() - (day - 1) * 86400000);
  const thursday = new Date(monday.getTime() + 3 * 86400000);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((thursday.getTime() - yearStart) / 86400000 + 1) / 7);
  return { id: `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`, monday: monday.toISOString().slice(0, 10) };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The page as plain lines, built only from what the engine returns.
 * @param {{ shift: object, repeats: object, project: string, week: {id: string, monday: string} }} data
 */
function pageLines({ shift, repeats, project, week }) {
  const L = [];
  L.push({ h: `Demand this week in ${project}, week of ${week.monday}` });
  L.push({ h2: 'Ideas that gained the most people' });
  const gained = shift.ideasGained || [];
  if (!gained.length) L.push({ p: 'No request was approved onto an idea this week.' });
  else L.push({ ul: gained.slice(0, 5).map((g) => `${g.idea}${g.title ? ` ${g.title}` : ''}: ${plural(g.requests, 'request', 'requests')} approved${g.people != null ? `, ${plural(g.people, 'person asks', 'people ask')} for it now` : ''}`) });
  const recover = shift.lastRecover;
  if (recover) {
    L.push({ p: `The last Recover added ${plural(recover.requestsAdded, 'request', 'requests')} and ${plural(recover.peopleAdded, 'person', 'people')} to the counts.` });
    if (recover.climbers.length) L.push({ ul: recover.climbers.map((c) => `${c.idea}${c.title ? ` ${c.title}` : ''}: up from place ${c.from} to place ${c.to}, ${plural(c.people, 'person', 'people')}`) });
  }
  L.push({ h2: 'Repeat ideas found' });
  if (!repeats.pairs.length) L.push({ p: 'No two open ideas read almost the same.' });
  else L.push({ ul: repeats.pairs.slice(0, 5).map((p) => `${p.a.key} ${p.a.title} and ${p.b.key} ${p.b.title}`) });
  L.push({ h2: 'Requests still unmatched' });
  L.push({ p: shift.stillUnmatched ? `${plural(shift.stillUnmatched, 'request waits', 'requests wait')} in the morning queue.` : 'The morning queue is empty.' });
  return L;
}

/** Confluence storage format for the lines. */
function toStorage(lines) {
  return lines.filter((l) => !l.h).map((l) => (l.h2 ? `<h2>${esc(l.h2)}</h2>` : l.p ? `<p>${esc(l.p)}</p>` : `<ul>${l.ul.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`)).join('');
}

const NO_CONFLUENCE = { ok: false, code: 'confluence-unavailable', message: 'Headcount could not write to Confluence. The app needs to be installed in Confluence with access to the chosen space. Ask a site admin, then press Write the page again.' };
const NO_SPACE = { ok: false, code: 'no-space', message: 'Pick the Confluence space for the weekly page in Settings first.' };

/**
 * Writes this week's page once per project and week. Never throws.
 * @param {{ confluence: {spaceId: Function, createPage: Function}, store: object, project: string, space: string, build: () => Promise<{shift: object, repeats: object}>, now: () => string }} args
 */
async function writeWeekly({ confluence, store, project, space, build, now = () => new Date().toISOString() }) {
  if (!space) return NO_SPACE;
  const week = weekOf(new Date(now()));
  const id = `${project}:${week.id}`;
  const done = await store.get('weekly_page', id);
  if (done && done.state === 'written') return { ok: true, already: true, week: week.id, pageId: done.pageId, title: done.title };
  const { shift, repeats } = await build();
  const lines = pageLines({ shift, repeats, project, week });
  const title = `Demand this week in ${project}, week of ${week.monday}`;
  try {
    const spaceId = await confluence.spaceId(space);
    if (!spaceId) return { ok: false, code: 'unknown-space', message: `Confluence has no space with the key ${space}. Check the key in Settings.` };
    const page = await confluence.createPage({ spaceId, title, html: toStorage(lines) });
    const record = { week: week.id, project, space, pageId: page.id, title, ideasMoved: (shift.ideasGained || []).length, state: 'written', at: now() };
    await store.set('weekly_page', id, record);
    return { ok: true, week: week.id, pageId: page.id, title, ideasMoved: record.ideasMoved };
  } catch (e) {
    await store.set('weekly_page', id, { week: week.id, project, space, state: 'failed', at: now(), detail: String(e && e.message).slice(0, 200) });
    return { ...NO_CONFLUENCE, detail: String(e && e.message).slice(0, 200) };
  }
}

/** The Confluence calls, over a request function (asApp().requestConfluence). */
function createConfluence(request, route) {
  const json = async (res) => { const t = await res.text(); return t ? JSON.parse(t) : null; };
  return {
    async spaceId(key) {
      const res = await request(route`/wiki/api/v2/spaces?keys=${key}`);
      if (!res.ok) throw new Error(`Confluence answered ${res.status}`);
      const body = await json(res);
      return body && body.results && body.results[0] ? body.results[0].id : null;
    },
    async createPage({ spaceId, title, html }) {
      const res = await request(route`/wiki/api/v2/pages`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ spaceId, status: 'current', title, body: { representation: 'storage', value: html } }) });
      if (!res.ok) throw new Error(`Confluence answered ${res.status}`);
      return json(res);
    },
  };
}

module.exports = { weekOf, pageLines, toStorage, writeWeekly, createConfluence, NO_SPACE, NO_CONFLUENCE };
