// Small decisions the screens make, kept out of the components so they can be tested on their own.

export type MacroContext = { type?: string; macro?: { isConfiguring?: boolean; isInserting?: boolean } | null; isConfiguring?: boolean; config?: Record<string, unknown> | null; project?: { key?: string } };

/** What a Confluence macro shows: the settings modal (Confluence sets `macro.isConfiguring`), or the table with the project and row count it was given. */
export function macroView(ext: MacroContext): { mode: 'config' | 'table'; project: string; limit: number } {
  const cfg = ext.config || {};
  const project = typeof cfg.project === 'string' ? cfg.project.trim().toUpperCase() : '';
  const n = Math.floor(Number(cfg.count));
  return { mode: ext.macro?.isConfiguring || ext.isConfiguring ? 'config' : 'table', project, limit: Number.isFinite(n) && n >= 1 ? Math.min(25, n) : 10 };
}

/** A project key as Jira writes it: capital letters and digits, starting with a letter. Empty is allowed (use the only project). */
export const validProjectKey = (s: string) => s === '' || /^[A-Z][A-Z0-9_]{1,9}$/.test(s);

/** The row count from the macro settings box: a whole number from 1 to 25, otherwise 10. */
export const rowCount = (s: string) => { const n = Math.floor(Number(s)); return Number.isFinite(n) && n >= 1 ? Math.min(25, n) : 10; };

/** The app is open as one of its modules: tells the page which screen to draw. */
export function screenFor(ext: { type?: string; issue?: { key?: string } } | undefined): 'panel' | 'admin' | 'macro' | 'project' {
  if (ext?.type === 'jira:issueContext' && ext.issue?.key) return 'panel';
  if (ext?.type === 'jira:adminPage') return 'admin';
  if (ext?.type === 'macro') return 'macro';
  return 'project';
}

/** The words under a table of ideas. */
export const tableNote = (shown: number, total: number) => (total > shown ? `Showing the top ${shown} of ${total} counted ideas.` : `${total} counted ${total === 1 ? 'idea' : 'ideas'}.`);

/** One project's row on the admin page, in plain words. */
export function adminLine(p: { mode: string; weeklySpace: string; lastWeekly: null | { week: string; state: string; title: string | null; space: string } }) {
  const counting = p.mode === 'own' ? 'Its own backlog' : p.mode === 'sample' ? 'The sample backlog' : 'Not chosen';
  if (!p.weeklySpace) return { counting, weekly: 'No space chosen' };
  const last = p.lastWeekly ? (p.lastWeekly.state === 'written' ? `last page ${p.lastWeekly.week}` : `${p.lastWeekly.week} did not write`) : 'no page yet';
  return { counting, weekly: `Space ${p.weeklySpace}, ${last}` };
}

export type Confidence = 'very likely' | 'likely' | 'check' | 'no match';

/** The word on a queue card and the colour of its lozenge. */
export const CONFIDENCE_WORD: Record<Confidence, { label: string; cls: string }> = {
  'very likely': { label: 'Very likely', cls: 'success' },
  likely: { label: 'Likely', cls: 'info' },
  check: { label: 'Check', cls: 'warn' },
  'no match': { label: 'No match', cls: '' },
};

/** What a key press does on the morning queue: approve, not a match, a new idea, or pick one of the proposed ideas. */
export function queueKey(e: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; targetTag?: string }, proposals: number): { do: 'approve' | 'reject' | 'new' | 'pick' | null; index?: number } {
  if (e.metaKey || e.ctrlKey || e.altKey) return { do: null };
  if (e.targetTag === 'INPUT' || e.targetTag === 'TEXTAREA') return { do: null };
  const k = e.key.toLowerCase();
  if (k === 'a') return { do: 'approve' };
  if (k === 'n') return { do: 'reject' };
  if (k === 'i') return { do: 'new' };
  if (['1', '2', '3'].includes(k) && proposals >= Number(k)) return { do: 'pick', index: Number(k) - 1 };
  return { do: null };
}

/** How many cards carry each confidence word, and what the queue header says about them. */
export function queueCounts(cards: { confidence: Confidence }[]) {
  const by = (w: Confidence) => cards.filter((c) => c.confidence === w).length;
  const n = { 'very likely': by('very likely'), likely: by('likely'), check: by('check'), 'no match': by('no match') };
  return { ...n, total: cards.length };
}

/** What the number beside a proposed idea means, with the top of its scale. */
/** How far a match score fills its bar, 0 to 100. */
export const fitWidth = (score: number, keywordWeight: number) => Math.round(Math.max(0, Math.min(1, score / (1 + keywordWeight))) * 100);
/** How a person is shown: by name, or by number when the name is not known (the sample leaves names out). */
export const personLabel = (name: string | null | undefined, n: number, sample: boolean) => name ?? `${sample ? 'Public user' : 'Jira user'} ${n}`;
export const scoreNote = (keywordWeight: number) => `The number is the match score, from 0 to ${1 + keywordWeight}: up to 1 for meaning, plus up to ${keywordWeight} for shared words.`;

/** The queue after new requests were matched: the card on screen stays first, the rest follow best first, without any a person has just decided. */
export function joinCards<T extends { request: string }>(shown: T[], found: T[], decided: Set<string>): T[] {
  const first = shown.slice(0, 1);
  return [...first, ...found.filter((c) => c.request !== first[0]?.request && !decided.has(c.request))];
}
