import { useRef, useState } from 'react';
import { rovo, router } from '@forge/bridge';
import { call } from './api';
import { Asked, PageResult, Wrote, askRovo, pagePath, rovoQuestion, writePage } from './decide';

type Props = {
  project: string;
  ideaKey: string;
  counts: 'ready' | 'writing' | 'failed';
  waiting: number;
  onWhoAsked: () => void;
  onOpenQueue: () => void;
  onNeedSpace: () => void;
};

/** What to do with the new top 10: see who asked, write the page for the team, ask the agent, or match what still waits. */
export function DecideActions({ project, ideaKey, counts, waiting, onWhoAsked, onOpenQueue, onNeedSpace }: Props) {
  const [busy, setBusy] = useState<null | 'page' | 'rovo'>(null);
  const [page, setPage] = useState<Wrote | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [copied, setCopied] = useState<null | 'yes' | 'no'>(null);
  const text = useRef<HTMLElement>(null);
  const question = rovoQuestion(project, ideaKey);
  const off = counts !== 'ready' || busy !== null;

  const write = async () => {
    setBusy('page'); setPage(null);
    const r = await writePage(() => call('writeWeekly') as Promise<PageResult>);
    setBusy(null);
    if (r.state === 'no-space') onNeedSpace(); else setPage(r);
  };
  const ask = async () => {
    setBusy('rovo'); setAsked(null); setCopied(null);
    setAsked(await askRovo(rovo, question));
    setBusy(null);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(question); setCopied('yes'); } catch {
      // The browser kept the clipboard: select the question so one key press copies it.
      if (text.current) getSelection()?.selectAllChildren(text.current);
      setCopied('no');
    }
  };

  return (
    <>
      <div className="actions">
        <button className="btn primary" onClick={onWhoAsked}>See who asked</button>
        <button className="btn" onClick={write} disabled={off} aria-busy={busy === 'page'}>{busy === 'page' ? 'Writing the page…' : 'Write this week\'s page'}</button>
        <button className="btn" onClick={ask} disabled={off} aria-busy={busy === 'rovo'}>{busy === 'rovo' ? 'Opening Rovo…' : 'Ask Rovo'}</button>
        <button className="btn" onClick={onOpenQueue}>{waiting ? `Match ${waiting} waiting requests` : 'Open the Morning queue'}</button>
      </div>
      <div aria-live="polite">
        {counts === 'writing' && <p className="muted decide-note">Writing the counts to your Jira issues. The page and Rovo read them, so both open when that is done.</p>}
        {counts === 'failed' && <p className="decide-note">The counts did not reach your Jira issues, so there is nothing for the page or Rovo to read. Press Retry at the top.</p>}
        {page?.state === 'written' && <div className="banner success decide-note" role="status"><div className="grow"><strong>{page.text}</strong></div>{page.pageId && <button className="btn" onClick={() => { router.open(pagePath(page.pageId!)).catch(() => {}); }}>Open the page</button>}</div>}
        {page?.state === 'failed' && <div className="banner error decide-note" role="alert"><div className="grow"><strong>{page.text}</strong></div><button className="btn" onClick={write} disabled={off}>Retry</button></div>}
        {asked?.state === 'opened' && <p className="muted decide-note">Rovo chat is open with the Headcount agent and this question: {question}</p>}
        {asked?.state === 'copy' && (
          <div className="banner decide-note" role="status"><div className="grow"><strong>{asked.why}</strong><code ref={text}>{question}</code></div>
            <span className="muted">{copied === 'yes' ? 'Copied.' : copied === 'no' ? 'Selected. Press Ctrl or Cmd and C.' : ''}</span><button className="btn" onClick={copy}>Copy</button></div>
        )}
      </div>
    </>
  );
}
