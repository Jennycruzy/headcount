import { invoke } from '@forge/bridge';

export type Confidence = 'very likely' | 'likely' | 'check' | 'no match';

export interface Match {
  id: string;
  key: string;
  title: string;
  score: number;
  semantic: number;
  keyword: number;
}

export interface MatchResult {
  matches: Match[];
  confidence: Confidence;
  noMatch: boolean;
  ideas: number;
  tookMs: number;
}

export interface Health {
  ready: boolean;
  ideas: number;
  model: string;
}

export const health = () => invoke<Health>('health');
export const matchRequest = (title: string, text: string) => invoke<MatchResult>('match', { title, text });
