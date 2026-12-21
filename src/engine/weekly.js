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

const plural = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/**
 * The page as plain lines, built only from what the engine returns.
 * @param {{ shift: object, repeats: object, project: string, week: {id: string, monday: string} }} data
 */
function pageLines({ shift, repeats, project, week }) {
  const L = [];
  L.push({ h: `Demand this week in ${project}, week of ${week.monday}` });
  const recover = shift.lastRecover;
  if (recover && recover.newInTop10.length) L.push({ h2: 'New in the top 10' }, { ul: recover.newInTop10.map((c) => c.says) });
  L.push({ h2: 'Ideas that climbed the most' });
  if (recover) L.push({ p: `Headcount has counted ${plural(recover.requestsCounted, 'request', 'requests')} toward these ideas and found ${plural(recover.peopleFound, 'person', 'people')} who had not asked on the ideas themselves.` });
  if (recover && recover.climbers.length) L.push({ ul: recover.climbers.map((c) => c.says) });
  else L.push({ p: recover ? 'No idea changed place.' : 'Recover has not run this week, so no idea changed place.' });
  L.push({ h2: 'Requests approved this week' });
  const gained = shift.ideasGained || [];
  if (!gained.length) L.push({ p: 'No request was approved onto an idea this week.' });
  else L.push({ ul: gained.slice(0, 5).map((g) => `${g.idea}${g.title ? ` ${g.title}` : ''}: ${plural(g.requests, 'request', 'requests')} approved${g.peopleNow != null ? `, ${plural(g.peopleNow, 'person asks', 'people ask')} for it now` : ''}`) });
  L.push({ h2: 'Repeat ideas found' });
  if (!repeats.pairs.length) L.push({ p: 'No two open ideas read almost the same.' });
  else L.push({ ul: repeats.pairs.slice(0, 5).map((p) => `${p.a.key} ${p.a.title} and ${p.b.key} ${p.b.title}`) });
  L.push({ h2: 'Requests still unmatched' });
  if (shift.stillUnmatched == null) L.push({ p: 'Jira did not say how many requests wait. Open the Morning queue in Headcount to see them.' });
  else L.push({ p: shift.stillUnmatched ? `${plural(shift.stillUnmatched, 'open request waits', 'open requests wait')} to be matched to an idea. Open the Morning queue in Headcount to match them.` : 'Every open request is matched to an idea.' });
  return L;
}

/** Confluence storage format for the lines. */
function toStorage(lines) {
  return lines.filter((l) => !l.h).map((l) => (l.h2 ? `<h2>${esc(l.h2)}</h2>` : l.p ? `<p>${esc(l.p)}</p>` : `<ul>${l.ul.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`)).join('');
}

const NO_CONFLUENCE = { ok: false, code: 'confluence-unavailable', message: 'Headcount could not write to Confluence. The app needs to be installed in Confluence with access to the chosen space. Ask a site admin, then press Write the page again.' };
const NO_SPACE = { ok: false, code: 'no-space', message: 'Pick the Confluence space for the weekly page in Settings first.' };

/**
 * Writes this week's page once per project and week. With `refresh` it brings that page up to date instead, unless a person
 * edited it or it is gone (then it is written again). Never throws.
 * @param {{ confluence: {spaceId: Function, createPage: Function, updatePage: Function}, store: object, project: string, space: string, build: () => Promise<{shift: object, repeats: object}>, now: () => string }} args
 */
async function writeWeekly({ confluence, store, project, space, build, refresh = false, now = () => new Date().toISOString() }) {
  if (!space) return NO_SPACE;
  const week = weekOf(new Date(now()));
  const id = `${project}:${week.id}`;
  const done = await store.get('weekly_page', id);
  const written = done && done.state === 'written' ? done : null;
  const found = written && { ok: true, already: true, week: week.id, pageId: written.pageId, title: written.title };
  if (written && !refresh) return found;
  const { shift, repeats } = await build();
  const lines = pageLines({ shift, repeats, project, week });
  const title = `Demand this week in ${project}, week of ${week.monday}`;
  if (written && written.space === space) {
    const version = (written.version || 1) + 1;
    try {
      const result = await confluence.updatePage({ pageId: written.pageId, title, html: toStorage(lines), version });
      if (result === 'edited') return { ...found, edited: true };
      if (result === 'updated') {
        await store.set('weekly_page', id, { ...written, version, ideasMoved: (shift.ideasGained || []).length, at: now() });
        return { ok: true, updated: true, week: week.id, pageId: written.pageId, title };
      }
    } catch (e) { return { ...NO_CONFLUENCE, detail: String(e && e.message).slice(0, 200) }; }
  }
  try {
    const spaceId = await confluence.spaceId(space);
    if (!spaceId) return { ok: false, code: 'unknown-space', message: `Confluence has no space with the key ${space}. Check the key in Settings.` };
    const page = await confluence.createPage({ spaceId, title, html: toStorage(lines) });
    const record = { week: week.id, project, space, pageId: page.id, version: 1, title, ideasMoved: (shift.ideasGained || []).length, state: 'written', at: now() };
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
    /** 'updated', 'edited' (the page has a newer version than the one Headcount wrote) or 'gone'. */
    async updatePage({ pageId, title, html, version }) {
      const res = await request(route`/wiki/api/v2/pages/${pageId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ id: pageId, status: 'current', title, body: { representation: 'storage', value: html }, version: { number: version, message: 'Brought up to date by Headcount' } }) });
      if (res.status === 409) return 'edited';
      if (res.status === 404) return 'gone';
      if (!res.ok) throw new Error(`Confluence answered ${res.status}`);
      return 'updated';
    },
  };
}

module.exports = { weekOf, pageLines, toStorage, writeWeekly, createConfluence, NO_SPACE, NO_CONFLUENCE };
