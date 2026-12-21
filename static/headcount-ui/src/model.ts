import sample from './generated/sample-ui.json';

export type Idea = (typeof sample.ideas)[number];
export type Cluster = { id: number; label: string; x: number; y: number; r: number; n: number };
export type Dataset = { sample: boolean; fetched: string; ideas: Idea[]; incoming: { k: string; t: string; d: string; v: number }[]; clusters: Cluster[]; example: string | null };
export type Unit = 'people' | 'votes';

export const SAMPLE: Dataset = { sample: true, fetched: sample.fetched, ideas: sample.ideas, incoming: sample.incoming, clusters: sample.clusters, example: sample.example };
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

/** The ideas that moved up the most places once the closed requests were counted (ranked by people), biggest first. */
export function biggestClimbs(ideas: Idea[], n = 5) {
  return ranking(ideas, 'people', true).filter((r) => r.was - r.rank > 0).sort((a, b) => b.was - b.rank - (a.was - a.rank) || a.rank - b.rank).slice(0, n);
}

/** What counting the closed requests changes at the top of the list: who enters the first n, who climbs inside it, who drops out. */
export function topChanges(ideas: Idea[], n = 10) {
  const all = ranking(ideas, 'people', true);
  const top = all.slice(0, n);
  return {
    entered: top.filter((r) => r.was > n),
    climbed: top.filter((r) => r.was <= n && r.was - r.rank >= 3),
    left: all.slice(n).filter((r) => r.was <= n),
  };
}

/** Why an idea grew, for the panel shown after Recover: the people found, where they were, and the closed request with the most votes. */
export function whyItGrew(idea: Idea) {
  const closed = [...idea.reqs].sort((a, b) => b.v - a.v || a.d.localeCompare(b.d));
  const biggest = closed[0];
  return {
    found: idea.people - idea.own,
    closed: closed.length,
    biggest: biggest ? { key: biggest.k, title: biggest.t, year: biggest.d.slice(0, 4), votes: biggest.v } : null,
  };
}

/** Closed requests by how they reach an idea. A request that reaches two ideas is counted once. */
export function closedCounts(ideas: Idea[]) {
  const direct = new Set<string>(); const chain = new Set<string>();
  ideas.forEach((i) => i.reqs.forEach((r) => (r.depth > 1 ? chain : direct).add(r.k)));
  chain.forEach((k) => direct.delete(k));
  return { direct: direct.size, chain: chain.size, all: direct.size + chain.size };
}

/** "17 more people and 112 more votes in 4 closed requests" without the parts that are zero. */
export function foundLine(found: number, votes: number, closed: number, linked = 0) {
  const where = [closed ? plural(closed, 'closed request', 'closed requests') : '', linked ? plural(linked, 'approved request', 'approved requests') : ''].filter(Boolean).join(' and ');
  const what = [found ? `${plural(found, 'more person', 'more people')}` : '', votes ? `${plural(votes, 'more vote', 'more votes')}` : ''].filter(Boolean).join(' and ');
  return what && where ? `${what} in ${where}` : what;
}
