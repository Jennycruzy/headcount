import { useCallback, useEffect, useState } from 'react';
import { call } from './api';

type Idea = { key: string; title: string; people: number | null };
type Pair = { a: Idea; b: Idea; similarity: number };
type Move = { request: string; title: string; type: string; alsoOnKeep: boolean; people: number; closed: boolean };
type Preview = {
  keep: { key: string; title: string; people: number }; other: { key: string; title: string; people: number };
  moves: Move[]; link: { from: string; to: string; says: string } | null;
  peopleBefore: number; peopleAfter: number; peopleGained: number; requestsAfter: number; closeNote: string;
};
type Done = { keep: string; other: string; moved: number; peopleBefore: number; people: number; closed: boolean; undoId: string; failures: { request: string; message: string }[] };

const people = (n: number | null) => (n === null ? 'not counted yet' : `${n.toLocaleString('en-US')} ${n === 1 ? 'person' : 'people'}`);

export function Repeats({ sample }: { sample: boolean }) {
  const [pairs, setPairs] = useState<Pair[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pair, setPair] = useState<Pair | null>(null);
  const [keep, setKeep] = useState<string>('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [close, setClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  const load = useCallback(async () => {
    const r = await call<{ pairs: Pair[] }>('repeatIdeas');
    if (!r.ok) { setError(r.message); setPairs([]); return; }
    setPairs(r.pairs);
  }, []);
  useEffect(() => { load(); }, [load]);

  const open = async (p: Pair, keepKey: string) => {
    setPair(p); setKeep(keepKey); setPreview(null); setClose(false); setError(null);
    const other = keepKey === p.a.key ? p.b.key : p.a.key;
    const r = await call<Preview>('mergePreview', { keep: keepKey, other });
    if (!r.ok) { setError(r.message); setPair(null); return; }
    setPreview(r);
  };
  const pickKeep = (key: string) => { if (pair) open(pair, key); };
  const cancel = () => { setPair(null); setPreview(null); };

  const run = async () => {
    if (!preview) return;
    setBusy(true); setError(null);
    const r = await call<Omit<Done, 'keep' | 'other'> & { keep: string; other: string }>('mergeIdeas', { keep: preview.keep.key, other: preview.other.key, close });
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    setDone(r); cancel(); await load();
  };
  const undo = async () => {
    if (!done) return;
    setBusy(true);
    const r = await call('mergeUndo', { undoId: done.undoId });
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    setDone(null); await load();
  };

  return (
    <div>
      <div className="head"><div><h2>Repeat ideas</h2><p>Pairs of open ideas whose titles read almost the same. Merge moves the requests and the people from one to the other. You choose which idea stays, and you see what will move before anything changes.</p></div></div>
      {error && <div className="banner error" role="alert"><div className="grow"><strong>{error}</strong></div></div>}
      {done && (
        <div className="banner success" role="status">
          <div className="grow"><strong>{done.other} merged into {done.keep}.</strong>
            {done.moved} {done.moved === 1 ? 'request moved' : 'requests moved'}. People on {done.keep}: <span className="tick bump num">{done.peopleBefore} → {done.people}</span>. {done.closed ? `${done.other} is closed.` : `${done.other} stays open and now links to ${done.keep}.`}
            {done.failures.length > 0 && <div>{done.failures.length} could not be moved and stayed where they were: {done.failures.map((f) => f.request).join(', ')}.</div>}</div>
          <button className="btn" onClick={undo} disabled={busy}>Undo</button>
        </div>
      )}
      {pair && preview ? (
        <section className="card merge" aria-labelledby="mtitle">
          <h3 id="mtitle">Merge these two ideas</h3>
          <fieldset className="pick" style={{ marginTop: 8 }}>
            <legend>Keep which idea?</legend>
            {[pair.a, pair.b].map((i) => (
              <label key={i.key} className="check"><input type="radio" name="keep" checked={keep === i.key} onChange={() => pickKeep(i.key)} /> <b>{i.key}</b> {i.title} <span className="muted">{people(i.people)}</span></label>
            ))}
          </fieldset>
          <h4 style={{ margin: '16px 0 4px' }}>What will move</h4>
          {preview.moves.length ? (
            <table className="data">
              <thead><tr><th>Request</th><th>Link</th><th>People</th><th /></tr></thead>
              <tbody>{preview.moves.map((m) => (
                <tr key={m.request}><td><b>{m.request}</b><div>{m.title}</div></td><td>{m.type}</td><td className="num">{m.people}</td><td>{m.alsoOnKeep ? <span className="lozenge">Already on {preview.keep.key}</span> : <span className="lozenge info">Moves</span>}</td></tr>
              ))}</tbody>
            </table>
          ) : <p className="muted">{preview.other.key} has no linked requests. Only the idea's own people move.</p>}
          <ul className="facts">
            <li>{preview.link ? <>New link: <b>{preview.link.says}</b>.</> : <>{preview.other.key} already duplicates {preview.keep.key}; no new link is needed.</>}</li>
            <li>People on {preview.keep.key}: <b className="num">{preview.peopleBefore} → {preview.peopleAfter}</b> ({preview.peopleGained === 0 ? 'nobody new' : `${preview.peopleGained} new`}). A person who asked on both ideas counts once.</li>
            <li>{preview.closeNote}</li>
          </ul>
          <label className="check"><input type="checkbox" checked={close} onChange={(e) => setClose(e.target.checked)} /> Close {preview.other.key}</label>
          <div className="actions" style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={run} disabled={busy}>{busy ? 'Merging…' : `Merge ${preview.other.key} into ${preview.keep.key}`}</button>
            <button className="btn" onClick={cancel} disabled={busy}>Cancel</button>
          </div>
        </section>
      ) : pairs === null ? <div className="skeleton" style={{ width: '60%' }} />
        : pairs.length === 0 ? <div className="card"><h3>No repeat ideas found.</h3><p className="muted" style={{ margin: '4px 0 0' }}>{sample ? 'No two sample ideas read almost the same.' : 'No two open ideas read almost the same. This list fills in as ideas are added.'}</p></div>
        : (
          <table className="data">
            <thead><tr><th>Idea</th><th>Idea</th><th>Alike</th><th /></tr></thead>
            <tbody>{pairs.map((p) => (
              <tr key={p.a.key + p.b.key}>
                {[p.a, p.b].map((i) => <td key={i.key}><b>{i.key}</b><div>{i.title}</div><span className="muted">{people(i.people)}</span></td>)}
                <td className="num">{Math.round(p.similarity * 100)}%</td>
                <td><button className="btn" onClick={() => open(p, p.a.people !== null && p.b.people !== null && p.b.people > p.a.people ? p.b.key : p.a.key)}>Merge…</button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
    </div>
  );
}
