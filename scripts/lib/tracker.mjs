// Polite anonymous reads from public issue trackers (jira.atlassian.com, issues.apache.org).
// At most two requests per second; every raw response is cached on disk.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
// The text form that is hashed and used: whitespace collapsed, first 300 characters (all the matcher reads), no edge spaces.
export const normText = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 300).trimEnd();
export const storedText = normText;

export const ROOT = path.resolve(new URL('../..', import.meta.url).pathname);
export const CACHE = path.join(ROOT, '.cache');
const GAP_MS = 600;
let last = 0;

async function politeGet(url) {
  const wait = last + GAP_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  for (let attempt = 0; attempt < 5; attempt++) {
    last = Date.now();
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 4000 * (attempt + 1)));
      continue;
    }
    if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
    return res.json();
  }
  throw new Error(`GET ${url} kept failing`);
}

export async function cachedSearch(base, jql, fields, maxResults = 50, startAt = 0) {
  const params = new URLSearchParams({ jql, fields, maxResults: String(maxResults) });
  if (startAt) params.set('startAt', String(startAt));
  const url = `${base}/rest/api/2/search?${params}`;
  const file = path.join(CACHE, 'raw', sha256(url) + '.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const body = await politeGet(url);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(body));
  return body;
}

export const TRACKERS = {
  'jira.atlassian.com': 'https://jira.atlassian.com',
  'issues.apache.org': 'https://issues.apache.org/jira',
};

// keys -> { key: normalised description }
export async function fetchDescriptions(tracker, keys) {
  const base = TRACKERS[tracker];
  const out = {};
  for (let i = 0; i < keys.length; i += 50) {
    const chunk = keys.slice(i, i + 50);
    const body = await cachedSearch(base, `key in (${chunk.join(',')})`, 'summary,description', 50);
    for (const issue of body.issues || []) out[issue.key] = normText(issue.fields.description);
  }
  return out;
}
