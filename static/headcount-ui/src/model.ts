import sample from './generated/sample-ui.json';

export type Idea = (typeof sample.ideas)[number];
export type Dataset = { sample: boolean; fetched: string; ideas: Idea[]; incoming: { k: string; t: string; d: string; v: number }[] };
export type Unit = 'people' | 'votes';

export const SAMPLE: Dataset = { sample: true, fetched: sample.fetched, ideas: sample.ideas, incoming: sample.incoming };
export const DATA = sample;
export const SOURCE = 'https://jira.atlassian.com/browse/';
export const T0 = Date.parse('2002-01-01');
export const T1 = Date.parse(sample.fetched);
export const bornOf = (date: string) => Math.max(0, Math.min(1, (Date.parse(date) - T0) / (T1 - T0)));
export const dateAt = (f: number) => new Date(T0 + f * (T1 - T0));

/** The number each idea is ranked and sized by, before and after Recover. */
export function valueOf(i: Idea, unit: Unit, recovered: boolean) {
  if (unit === 'votes') return recovered ? i.votes + i.votesNotCounted : i.votes;
  return recovered ? i.people : i.own;
}

export type Ranked = { idea: Idea; rank: number; value: number; was: number };

/** Ranked list for a unit. `was` is the rank before Recover; ties keep key order. */
export function ranking(ideas: Idea[], unit: Unit, recovered: boolean, upTo = 1): Ranked[] {
  const visible = ideas.filter((i) => bornOf(i.created) <= upTo);
  const order = (rec: boolean) => [...visible].sort((a, b) => valueOf(b, unit, rec) - valueOf(a, unit, rec) || a.k.localeCompare(b.k));
  const before = new Map(order(false).map((i, n) => [i.k, n + 1]));
  return order(recovered).map((idea, n) => ({ idea, rank: n + 1, value: valueOf(idea, unit, recovered), was: before.get(idea.k) ?? n + 1 }));
}

export const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const initials = (hash: string) => hash.slice(0, 2).toUpperCase();
