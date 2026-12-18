import { useEffect, useState } from 'react';
import { view } from '@forge/bridge';
import { call } from './api';
import { MacroContext, macroView, rowCount, tableNote, validProjectKey } from './logic';

type Top = { project: string; total: number; rows: { key: string; title: string | null; people: number; requests: number }[] };

/** The Confluence macro: a live table of the ideas with the most people asking. */
export function TopDemand({ ext }: { ext: MacroContext }) {
  const v = macroView(ext);
  if (v.mode === 'config') return <MacroSettings initial={ext.config || {}} />;
  return <Table project={v.project} limit={v.limit} />;
}

function Table({ project, limit }: { project: string; limit: number }) {
  const [top, setTop] = useState<Top | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    call<Top>('topDemand', { project, limit }).then((r) => { if (r.ok) setTop(r); else setError(r.message); });
  }, [project, limit]);
  if (error) return <div className="banner" role="status"><div className="grow"><strong>{error}</strong></div></div>;
  if (!top) return <div className="skeleton" style={{ width: '60%', margin: 8 }} />;
  return (
    <div className="card" style={{ margin: 4 }}>
      <h3 style={{ margin: '0 0 8px' }}>Top demand in {top.project}</h3>
      <table className="demand-table">
        <thead><tr><th scope="col">Idea</th><th scope="col" style={{ textAlign: 'right' }}>People asking</th><th scope="col" style={{ textAlign: 'right' }}>Requests</th></tr></thead>
        <tbody>{top.rows.map((r) => (
          <tr key={r.key}><td><strong>{r.key}</strong> {r.title}</td><td style={{ textAlign: 'right' }}>{r.people.toLocaleString('en-US')}</td><td style={{ textAlign: 'right' }}>{r.requests.toLocaleString('en-US')}</td></tr>
        ))}</tbody>
      </table>
      <p className="muted" style={{ margin: '8px 0 0' }}>{tableNote(top.rows.length, top.total)}</p>
    </div>
  );
}

function MacroSettings({ initial }: { initial: Record<string, unknown> }) {
  const [project, setProject] = useState(String(initial.project ?? ''));
  const [count, setCount] = useState(String(initial.count ?? '10'));
  const key = project.trim().toUpperCase();
  const ok = validProjectKey(key);
  return (
    <form className="card" style={{ margin: 8 }} onSubmit={(e) => { e.preventDefault(); if (ok) void view.submit({ config: { project: key, count: String(rowCount(count)) } }); }}>
      <label htmlFor="macro-project" style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>Jira project key</label>
      <input id="macro-project" className="input" value={project} onChange={(e) => setProject(e.target.value)} placeholder="Leave empty for the only project" aria-invalid={!ok} style={{ width: 260 }} />
      {!ok && <p role="alert" style={{ color: 'var(--ds-text-danger, #ae2e24)' }}>A project key is capital letters and numbers, for example HC.</p>}
      <label htmlFor="macro-count" style={{ display: 'block', fontWeight: 600, margin: '12px 0 4px' }}>Rows to show (1 to 25)</label>
      <input id="macro-count" className="input" value={count} onChange={(e) => setCount(e.target.value)} inputMode="numeric" style={{ width: 80 }} />
      <div style={{ marginTop: 12 }}><button className="btn primary" type="submit" disabled={!ok}>Save</button></div>
    </form>
  );
}
