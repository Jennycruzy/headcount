import { useEffect, useState } from 'react';
import { call, Job } from './api';
import { Config, WhatCounts } from './TypePicker';
import { JqlCard } from './JqlCard';
import { pageSaid } from './decide';

type SettingsState = { project: string; weeklySpace: string; lastWeekly: null | { week: string; state: string; title: string | null; space: string }; graphConnected: boolean; jql?: string };
type Written = { title?: string; week?: string; already?: boolean; updated?: boolean; edited?: boolean; ideasMoved?: number };

export function Settings({ why = null, own, project, config }: { why?: string | null; own: boolean; project: string; config: Config | null }) {
  const [s, setS] = useState<SettingsState | null>(null);
  const [space, setSpace] = useState('');
  const [note, setNote] = useState<{ kind: 'info' | 'error' | 'success'; text: string } | null>(why ? { kind: 'info', text: why } : null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<SettingsState>('getSettings').then((r) => { if (r.ok) { setS(r); setSpace((typed) => typed || r.weeklySpace); } else setNote({ kind: 'error', text: r.message }); });
  }, []);

  const save = async () => {
    setBusy(true); setNote(null);
    const r = await call<SettingsState>('saveSettings', { weeklySpace: space });
    if (r.ok) { setS((old) => (old ? { ...old, weeklySpace: r.weeklySpace, lastWeekly: r.lastWeekly } : old)); setNote({ kind: 'success', text: r.weeklySpace ? `Saved. The weekly page goes to the ${r.weeklySpace} space.` : 'Saved. No weekly page will be written.' }); }
    else setNote({ kind: 'error', text: r.message });
    setBusy(false);
  };
  const writeNow = async () => {
    setBusy(true); setNote(null);
    const r = await call<Written>('writeWeekly');
    if (r.ok) {
      setNote({ kind: 'success', text: pageSaid(r) });
      const again = await call<SettingsState>('getSettings');
      if (again.ok) setS(again);
    } else setNote({ kind: 'error', text: r.message });
    setBusy(false);
  };

  // Sends every count to the Teamwork Graph now: runs Recover again, which writes who asked for what once the graph is connected.
  // Needed when the graph is connected after Recover has already run.
  const sendToGraph = async () => {
    setBusy(true); setNote({ kind: 'info', text: 'Sending the counts to the Teamwork Graph…' });
    const r = await call<{ job: Job }>('startRecover');
    if (!r.ok) { setNote({ kind: 'error', text: r.message }); setBusy(false); return; }
    let job = r.job;
    for (let i = 0; i < 200 && job.state !== 'done' && job.state !== 'failed'; i++) {
      await new Promise((ok) => setTimeout(ok, 1500));
      const st = await call<{ job: Job }>('jobStatus', { id: job.id });
      if (st.ok && st.job) job = st.job;
    }
    const g = (job.result as { graph?: { ok: boolean; written?: number; total?: number; partial?: boolean; code?: string | null } } | null)?.graph;
    if (job.state === 'failed') setNote({ kind: 'error', text: job.error?.message || 'Sending stopped. Press the button again.' });
    else if (!g) setNote({ kind: 'error', text: 'The counts were redone, but nothing was sent: the Teamwork Graph is not connected for this site.' });
    else if (!g.ok) setNote({ kind: 'error', text: g.code === 'not-connected' ? 'The Teamwork Graph is not connected yet. Connect Headcount first, then press this again.' : 'The Teamwork Graph did not take the update. Counts are kept; press the button again.' });
    else setNote({ kind: 'success', text: `Sent ${(g.written ?? 0).toLocaleString('en-US')} of ${(g.total ?? 0).toLocaleString('en-US')} items to the Teamwork Graph${g.partial ? ' so far; press again to send the rest' : ''}. Rovo Search and every agent on this site can now find who asked for each idea.` });
    setBusy(false);
  };

  return (
    <div>
      <div className="head"><div><h2>Settings</h2><p>Where Headcount writes its weekly page, and whether the Teamwork Graph is connected.</p></div></div>
      {note && <div className={`banner${note.kind === 'error' ? ' error' : ''}`} role={note.kind === 'error' ? 'alert' : 'status'}><div className="grow"><strong>{note.text}</strong></div></div>}
      {own && <WhatCounts project={project} config={config} />}
      <div className="card" style={{ marginTop: 16 }}>
        <h3>Weekly page</h3>
        <p className="muted" style={{ margin: '4px 0 12px' }}>Once a week Headcount writes "Demand this week" to a Confluence space: the ideas that entered the top 10 or climbed the most, the requests approved, repeat ideas found, and how many requests still wait. Plain text.</p>
        <label htmlFor="space" style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Confluence space key</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input id="space" className="input" value={space} onChange={(e) => setSpace(e.target.value)} placeholder="For example PROD" autoFocus={!!why} maxLength={255} style={{ width: 200 }} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
          <button className="btn primary" onClick={save} disabled={busy || !s || space === s.weeklySpace}>Save</button>
          <button className="btn" onClick={writeNow} disabled={busy || !s || !s.weeklySpace || space !== s.weeklySpace}>Write this week's page now</button>
        </div>
        {!s?.weeklySpace && <p className="muted" style={{ marginTop: 8 }}>Type the key of the space (the short name in its address, for example PROD) and press Save.</p>}
        {s?.lastWeekly && <p className="muted" style={{ marginTop: 8 }}>{s.lastWeekly.state === 'written' ? `Last page: ${s.lastWeekly.title} in ${s.lastWeekly.space}.` : `The last try for ${s.lastWeekly.week} did not write. Press Write this week's page now to try again.`}</p>}
      </div>
      {s?.jql && <JqlCard jql={s.jql} />}
      <div className="card" style={{ marginTop: 16 }}>
        <h3>Teamwork Graph</h3>
        {s === null ? <div className="skeleton" style={{ width: '40%' }} />
          : s.graphConnected
            ? <>
                <p><span className="lozenge success">Connected</span> Recover and every approval publish who asked for what, so other Atlassian tools can read it.</p>
                <button className="btn primary" style={{ marginTop: 12 }} onClick={sendToGraph} disabled={busy}>Send all counts to the Teamwork Graph now</button>
              </>
            : <p><span className="lozenge">Not connected</span> A Jira admin presses Connect for Headcount in Atlassian Administration, under Connected apps. Counts are kept either way.</p>}
      </div>
    </div>
  );
}
