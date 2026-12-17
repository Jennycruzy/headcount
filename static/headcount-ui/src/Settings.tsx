import { useEffect, useState } from 'react';
import { call } from './api';
import { Config, WhatCounts } from './TypePicker';

type SettingsState = { project: string; weeklySpace: string; lastWeekly: null | { week: string; state: string; title: string | null; space: string }; graphConnected: boolean };
type Written = { title?: string; week?: string; already?: boolean; ideasMoved?: number };

export function Settings({ own, project, config }: { own: boolean; project: string; config: Config | null }) {
  const [s, setS] = useState<SettingsState | null>(null);
  const [space, setSpace] = useState('');
  const [note, setNote] = useState<{ kind: 'info' | 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    call<SettingsState>('getSettings').then((r) => { if (r.ok) { setS(r); setSpace(r.weeklySpace); } else setNote({ kind: 'error', text: r.message }); });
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
      setNote({ kind: 'success', text: r.already ? `This week's page is already there: ${r.title}.` : `Wrote the page: ${r.title}.` });
      const again = await call<SettingsState>('getSettings');
      if (again.ok) setS(again);
    } else setNote({ kind: 'error', text: r.message });
    setBusy(false);
  };

  return (
    <div>
      <div className="head"><div><h2>Settings</h2><p>Where Headcount writes its weekly page, and whether the Teamwork Graph is connected.</p></div></div>
      {note && <div className={`banner${note.kind === 'error' ? ' error' : ''}`} role={note.kind === 'error' ? 'alert' : 'status'}><div className="grow"><strong>{note.text}</strong></div></div>}
      {own && <WhatCounts project={project} config={config} />}
      <div className="card" style={{ marginTop: 16 }}>
        <h3>Weekly page</h3>
        <p className="muted" style={{ margin: '4px 0 12px' }}>Once a week Headcount writes "Demand this week" to a Confluence space: the ideas that gained the most people, repeat ideas found, and the requests still unmatched. Plain text.</p>
        <label htmlFor="space" style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Confluence space key</label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input id="space" className="input" value={space} onChange={(e) => setSpace(e.target.value)} placeholder="PROD" maxLength={255} style={{ width: 200 }} onKeyDown={(e) => { if (e.key === 'Enter') save(); }} />
          <button className="btn primary" onClick={save} disabled={busy || !s || space === s.weeklySpace}>Save</button>
          <button className="btn" onClick={writeNow} disabled={busy || !s || !s.weeklySpace || space !== s.weeklySpace}>Write this week's page now</button>
        </div>
        {!s?.weeklySpace && <p className="muted" style={{ marginTop: 8 }}>Type the key of the space (the short name in its address, for example PROD) and press Save.</p>}
        {s?.lastWeekly && <p className="muted" style={{ marginTop: 8 }}>{s.lastWeekly.state === 'written' ? `Last page: ${s.lastWeekly.title} in ${s.lastWeekly.space}.` : `The last try for ${s.lastWeekly.week} did not write. Press Write this week's page now to try again.`}</p>}
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h3>Teamwork Graph</h3>
        {s === null ? <div className="skeleton" style={{ width: '40%' }} />
          : s.graphConnected
            ? <p><span className="lozenge success">Connected</span> Recover and every approval publish who asked for what, so other Atlassian tools can read it.</p>
            : <p><span className="lozenge">Not connected</span> A Jira admin presses Connect for Headcount in Atlassian Administration, under Connected apps. Counts are kept either way.</p>}
      </div>
    </div>
  );
}
