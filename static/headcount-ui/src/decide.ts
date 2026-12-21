// What the buttons on the "What changed in your top 10" card do, kept out of the component so it can be tested.
import type { Result } from './api';

/** The agent as manifest.yml declares it. */
export const AGENT = { key: 'headcount-agent', name: 'Headcount' } as const;
export type RovoBridge = { isEnabled: () => Promise<boolean>; open: (p: { type: 'forge'; agentKey: string; agentName: string; prompt: string }) => Promise<void> };

/** The question the card hands to the agent. It names the project, because the app can be set up in several. */
export const rovoQuestion = (project: string, ideaKey: string) => `In project ${project}, how many people ask for ${ideaKey}, and which requests did they come through?`;

const within = <T,>(p: Promise<T>, ms: number) => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('no answer')), ms); })]).finally(() => clearTimeout(timer));
};

export type Asked = { state: 'sent' | 'copy'; why: string };
/** Jira can accept the call and still show no chat, and it does not say so. The card therefore never claims the chat is open. */
export const SENT = 'Jira was asked to open Rovo with the Headcount agent. If no chat appears on the right, click Ask Rovo at the top of Jira, pick the Headcount agent and ask:';
/** Asks Jira to open the Headcount agent in Rovo chat. Whatever happens, the question comes back with what to do next. Never throws. */
export async function askRovo(rovo: RovoBridge, prompt: string, ms = 10000): Promise<Asked> {
  try {
    if (!(await within(rovo.isEnabled(), ms))) return { state: 'copy', why: 'Rovo is off on this site. Where Rovo is on, pick the Headcount agent and ask:' };
    await within(rovo.open({ type: 'forge', agentKey: AGENT.key, agentName: AGENT.name, prompt }), ms);
    return { state: 'sent', why: SENT };
  } catch { return { state: 'copy', why: 'Rovo chat did not open from here. Open Rovo, pick the Headcount agent and ask:' }; }
}

export type PageResult = Result<{ title?: string; pageId?: string; already?: boolean; updated?: boolean; edited?: boolean }>;
/** What happened to the page, in one sentence. The card and Settings both say it. */
export const pageSaid = (r: { title?: string; already?: boolean; updated?: boolean; edited?: boolean }) => (r.edited ? `Someone edited this week's page in Confluence, so Headcount left it as it is: ${r.title}.` : r.updated ? `Brought this week's page up to date: ${r.title}.` : r.already ? `This week's page is already there: ${r.title}.` : `Wrote the page: ${r.title}.`);
export type Wrote = { state: 'written'; text: string; pageId: string | null } | { state: 'no-space' } | { state: 'failed'; text: string };
/** Writes this week's page through the app's own action and says what happened. Never throws. */
export async function writePage(write: () => Promise<PageResult>): Promise<Wrote> {
  try {
    const r = await write();
    if (r.ok) return { state: 'written', text: pageSaid(r), pageId: r.pageId ?? null };
    return r.code === 'no-space' ? { state: 'no-space' } : { state: 'failed', text: r.message };
  } catch { return { state: 'failed', text: 'The page was not written: Headcount did not answer. Press the button again.' }; }
}
export const PICK_SPACE = 'Choose a Confluence space first. Type its key under Weekly page, press Save, then press Write this week\'s page now.';
export const pagePath = (pageId: string) => `/wiki/pages/viewpage.action?pageId=${encodeURIComponent(pageId)}`;

/** The page and the agent read the stored counts, so both wait until Recover has written them. */
export function countsState(job: { state: string } | null, counted: boolean): 'ready' | 'writing' | 'failed' {
  if (!job) return counted ? 'ready' : 'writing';
  return job.state === 'done' ? 'ready' : job.state === 'failed' ? 'failed' : 'writing';
}

/** The line beside Recover: why to press it. */
export const whyRecover = (closed: number) => (closed === 0 ? '' : closed === 1 ? '1 closed request is not counted yet. Recover adds the people who asked there.' : `${closed.toLocaleString('en-US')} closed requests are not counted yet. Recover adds the people who asked there.`);
