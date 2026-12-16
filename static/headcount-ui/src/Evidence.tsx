import { useEffect, useState } from 'react';
import { call, Evidence } from './api';
import { DATA, SOURCE, initials, plural } from './model';

const COLORS = ['#ffd27a', '#6fb8ff', '#ff8f70', '#9fe0b2', '#c5b3ff', '#f2a8d0'];
const colorOf = (id: string) => COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

/** What the page can show for a sample idea before the engine has counted it: the public requests and their numbers. */
function localEvidence(source: string): Evidence | null {
  const idea = DATA.ideas.find((i) => i.k === source);
  if (!idea) return null;
  return {
    counted: true, idea: source, title: idea.t, people: idea.people, ownPeople: idea.own, votes: idea.votes, votesNotCounted: idea.votesNotCounted, closedRequests: idea.closed, linkedRequests: 0,
    requests: idea.reqs.map((r) => ({ key: r.k, title: r.t, url: SOURCE + r.k, closed: true, votes: r.v, created: r.d, people: 0 })), rows: [], undoable: [], undone: [],
  };
}

export function useEvidence(key: string | null, source: string | null) {
  const [ev, setEv] = useState<Evidence | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!key) return;
    let live = true;
    setState('loading');
    call<Evidence>('evidence', { issue: key }).then((r) => {
      if (!live) return;
      if (!r.ok) { setState('error'); setMessage(r.message); return; }
      setEv(r.counted || !source ? r : localEvidence(source) ?? r);
      setState('idle');
    }).catch(() => { if (live) { setState('error'); setMessage('Headcount could not read this idea. Press Retry.'); } });
    return () => { live = false; };
  }, [key, source, tick]);
  return { ev, state, message, retry: () => setTick((t) => t + 1) };
}

export function EvidenceBody({ ev, sample, onUndo }: { ev: Evidence; sample: boolean; onUndo?: (id: string) => void }) {
  if (!ev.counted) {
    return (
      <div className="banner"><div className="grow"><strong>This idea has not been counted yet.</strong>Open the Headcount page from the project sidebar and press Recover. Then its people appear here.</div></div>
    );
  }
  const people = ev.rows ?? [];
  const url = (r: { key: string; url: string | null }) => r.url ?? undefined;
  return (
    <div>
      <p className="big num">{plural(ev.people ?? 0, 'person', 'people')} asked for this.</p>
      <p className="muted">
        {ev.ownPeople} on the idea itself, {(ev.people ?? 0) - (ev.ownPeople ?? 0)} more through {plural((ev.closedRequests ?? 0) + (ev.linkedRequests ?? 0), 'request', 'requests')}.
        {' '}Votes are kept apart: {plural(ev.votes ?? 0, 'vote', 'votes')} on the idea and {plural(ev.votesNotCounted ?? 0, 'vote', 'votes')} on its requests, which do not say who voted.
        {sample && <> <span className="lozenge info">Sample</span> People are shown as short ids; each request links to its public source issue.</>}
      </p>
      {ev.shipped && <div className="banner success group"><div className="grow"><strong>This idea shipped.</strong>These {ev.people} people are the ones to tell.</div></div>}
      <div className="group">
        <h3>Requests behind this idea</h3>
        <table className="data">
          <thead><tr><th>Request</th><th>Votes</th><th>Opened</th></tr></thead>
          <tbody>
            {(ev.requests ?? []).map((r) => (
              <tr key={r.key}>
                <td>{url(r) ? <a href={url(r)} target="_blank" rel="noreferrer">{r.key}</a> : r.key} {r.closed && <span className="lozenge">Closed</span>}<div className="muted">{r.title}</div></td>
                <td className="num">{r.votes}</td>
                <td className="num">{r.created.slice(0, 10)}</td>
              </tr>
            ))}
            {!(ev.requests ?? []).length && <tr><td colSpan={3} className="muted">No requests are linked yet. Approve matches in the Morning queue to add some.</td></tr>}
          </tbody>
        </table>
      </div>
      {people.length > 0 && (
        <div className="group">
          <h3>People</h3>
          {people.map((p) => (
            <div className="person" key={p.id}>
              <span className="avatar" style={{ ['--c' as string]: colorOf(p.id) }} aria-hidden="true">{p.name ? p.name.slice(0, 2).toUpperCase() : initials(p.id)}</span>
              <span>{p.name ?? `Person ${p.id.slice(0, 6)}`}
                <small>{p.via.slice(0, 2).map((v, i) => <span key={i}>{i ? ' · ' : ''}{v.role} {v.url ? <a href={v.url} target="_blank" rel="noreferrer">{v.request}</a> : v.request}</span>)}{p.via.length > 2 ? ` · and ${p.via.length - 2} more` : ''}</small>
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="group">
        <h3>Undo history</h3>
        {(ev.undoable ?? []).map((u) => (
          <div className="item" key={u.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '4px 0' }}>
            <span>{u.request} linked here by {u.by}</span>
            {onUndo && <button className="btn" onClick={() => onUndo(u.id)}>Undo</button>}
          </div>
        ))}
        {(ev.undone ?? []).map((u) => <div className="muted" key={u.id}>{u.request} was unlinked. Counts went back to what they were.</div>)}
        {!(ev.undoable ?? []).length && !(ev.undone ?? []).length && <p className="muted">Nothing has been linked here yet. Every link you approve can be undone from this list.</p>}
      </div>
    </div>
  );
}

export function Drawer({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onClose]);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title}>
        <header><h2>{title}</h2><button className="btn subtle" onClick={onClose} aria-label="Close">Close <kbd>Esc</kbd></button></header>
        <div className="body">{children}</div>
      </aside>
    </>
  );
}

export function IdeaDrawer({ source, jiraKey, sample, onClose }: { source: string; jiraKey: string; sample: boolean; onClose: () => void }) {
  const { ev, state, message, retry } = useEvidence(jiraKey, source);
  const idea = DATA.ideas.find((i) => i.k === source);
  const undo = async (id: string) => { await call('undo', { undoId: id }); retry(); };
  return (
    <Drawer title={idea ? `${idea.k}  ${idea.t}` : jiraKey} onClose={onClose}>
      {state === 'loading' && !ev && <div className="skeleton" style={{ width: '60%' }} />}
      {state === 'error' && <div className="banner error"><div className="grow"><strong>{message}</strong></div><button className="btn" onClick={retry}>Retry</button></div>}
      {ev && <EvidenceBody ev={ev} sample={sample} onUndo={undo} />}
    </Drawer>
  );
}
