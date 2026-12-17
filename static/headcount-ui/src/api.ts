import { invoke } from '@forge/bridge';

export type Failure = { ok: false; code: string | null; message: string; detail?: string | null };
export type Ok<T> = { ok: true } & T;
export type Result<T> = Ok<T> | Failure;

export const call = <T,>(name: string, payload: Record<string, unknown> = {}) => invoke<Result<T>>(name, payload);

export type LoadStatus = {
  state: 'none' | 'running' | 'done';
  total: number;
  created?: number;
  closed?: number;
  linked?: number;
  errorCount?: number;
  errors?: { source: string; message: string }[];
};
export type Workspace = { project: string; mode: 'sample' | 'own' | null; load: Result<LoadStatus> };
export type CountRow = { key: string; source: string | null; people: number; own: number; votes: number; votesNotCounted: number; closed: number; linked: number };
export type Counts = { mode: string | null; config?: { ideaTypes: string[]; requestTypes: string[]; linkTypes: string[] } | null; notes?: { ranking: string | null; selftest: string | null; people?: string | null }; ideas: CountRow[]; lastRecover: null | { id: string; ideas: number; requestsAdded: number; peopleAdded: number; deadEnds: unknown[] | number; propertyFailures: unknown[] } };
export type Job<R = unknown> = { id: string; kind: string; state: 'queued' | 'running' | 'done' | 'failed'; progress: unknown; result: R | null; error: Failure | null };
export type Card = {
  request: string; title: string; text: string; project: string; sourceUrl: string | null; created: string; votes: number; people: number;
  proposals: { key: string; title: string; score: number }[]; confidence: 'very likely' | 'likely' | 'check' | 'no match'; noMatch: boolean; draft: string;
  publicStatus: 'closed' | 'open' | null;
};
export type PublicAnswer = { key: string; source: string; title: string; url: string | null; matched: boolean };
export type QueueSummary = { decided: number; matchedPublic: number };
export type Evidence = {
  counted: boolean; idea: string; title?: string; status?: string | null; shipped?: boolean; people?: number; ownPeople?: number; foundPeople?: number; votes?: number; votesNotCounted?: number; votesOnClosed?: number; votesOnLinked?: number;
  closedRequests?: number; linkedRequests?: number; updated?: string;
  requests?: { key: string; title: string; url: string | null; closed: boolean; votes: number; created: string; people: number }[];
  rows?: { id: string; name: string | null; hash: boolean; onIdea: boolean; via: { request: string; role: string; url: string | null; date: string }[] }[];
  undoable?: { id: string; request: string; by: string; at: string }[];
  undone?: { id: string; request: string; at: string }[];
};
type Score = { firstPick: number; top3: number; firstPickCount: number; top3Count: number };
export type SelfTest = {
  tooFew?: boolean; needed?: number; message?: string;
  n: number; filedFrom: string | null; filedTo: string | null;
  replay: Score; keyword: Score; cold: Score; keywordCold: Score;
  byWord: Record<string, { n: number; right: number }>;
  misses: { request: string; title: string; url?: string | null; truth: { key: string; title: string }; picked: { key: string; title: string } | null; inTop3: boolean; confidence: string }[];
};
