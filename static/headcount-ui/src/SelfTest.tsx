import { useEffect, useState } from 'react';
import { call, Job, SelfTest as Result } from './api';
import { SOURCE } from './model';
import evidence from './generated/evidence-ui.json';

function Bar({ label, value, kw, note }: { label: string; value: number; kw?: boolean; note?: string }) {
  return (
    <div className={`bar${kw ? ' kw' : ''}`}>
      <span>{label}{note && <small className="muted" style={{ display: 'block' }}>{note}</small>}</span>
      <div className="track"><div className="fill" style={{ ['--w' as string]: `${value}%`, width: `${value}%` }} /></div>
      <b className="num">{value}%</b>
    </div>
  );
}

export function SelfTest({ sample, note }: { sample: boolean; note: string | null }) {
  const [res, setRes] = useState<Result | null>(null);
  const [state, setState] = useState<'loading' | 'idle' | 'running'>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { call<{ result: Result | null }>('lastSelfTest').then((r) => { if (r.ok) setRes(r.result); setState('idle'); }); }, []);

  const [ran, setRan] = useState(false);
  const run = async () => {
    setState('running'); setError(null); setRan(false);
    const r = await call<{ job: Job }>('startSelfTest');
    if (!r.ok) { setError(r.message); setState('idle'); return; }
    let job = r.job;
    for (let n = 0; n < 150 && job.state !== 'done' && job.state !== 'failed'; n++) {
      await new Promise((res) => setTimeout(res, 1500));
      const s = await call<{ job: Job }>('jobStatus', { id: job.id });
      if (s.ok && s.job) job = s.job;
    }
    if (job.state === 'failed') setError(job.error?.message ?? 'The self-test stopped. Press Run again.');
    else { const out = job.result as Partial<Result> | null; if (out?.replay || out?.tooFew) setRes(out as Result); setRan(true); }
    setState('idle');
  };

  return (
    <div>
      <div className="head"><div><h2>Test it on your own backlog</h2>
        <p>Headcount replays up to 100 requests in the order they were filed. Each one is matched using only the links that existed before it was filed, and scored next to keyword search. It only reads; nothing in Jira changes.</p></div>
        <button className="btn primary" onClick={run} disabled={state !== 'idle'}>{state === 'running' ? 'Testing…' : res ? 'Run again' : 'Run the test'}</button></div>
      {error && <div className="banner error" role="alert"><div className="grow"><strong>{error}</strong></div></div>}
      {state === 'running' && <div className="banner" role="status"><div className="grow"><strong>Replaying past requests…</strong>This takes under a minute and only reads.</div></div>}
      {ran && res && !res.tooFew && <div className="banner success" role="status"><div className="grow"><strong>Done. {res.n} requests replayed just now.</strong>Nothing in Jira changed.</div></div>}
      {state === 'loading' && <div className="skeleton" style={{ width: '40%' }} />}
      {!res && state === 'idle' && <div className="card"><h3>No test has run on this project yet.</h3><p className="muted" style={{ margin: '4px 0 12px' }}>The test uses up to 100 requests that already have an idea, picked by a fixed rule. Press Run the test; it takes under a minute.</p></div>}
      {!sample && note && !res && <div className="banner" role="status"><div className="grow"><strong>{note}</strong>The test replays requests that already have an idea, so it needs some to start from.</div></div>}
      {res && res.tooFew && <div className="card"><h3>{res.message}</h3><p className="muted" style={{ margin: '4px 0 0' }}>The test replays requests that already have an idea. Link more requests to ideas, then run it again.</p></div>}
      {res && !res.tooFew && (
        <>
          <div className="card">
            <h3>First pick, {res.n} requests</h3>
            <p className="muted">As it would have happened{res.filedFrom && res.filedTo ? `, ${res.filedFrom} to ${res.filedTo}` : ''}: requests in the order they were filed, each matched using only the links that existed before it was filed. Keyword search gets the same text.</p>
            <div className="bars">
              <Bar label="Headcount" value={res.replay.firstPick} note={`${res.replay.firstPickCount} of ${res.n}`} />
              <Bar label="Keyword search" value={res.keyword.firstPick} kw note={`${res.keyword.firstPickCount} of ${res.n}`} />
            </div>
            <h3 style={{ marginTop: 16 }}>Right answer in the top 3</h3>
            <div className="bars">
              <Bar label="Headcount" value={res.replay.top3} note={`${res.replay.top3Count} of ${res.n}`} />
              <Bar label="Keyword search" value={res.keyword.top3} kw note={`${res.keyword.top3Count} of ${res.n}`} />
            </div>
            <p className="muted">The harder run, with the past requests of the right idea hidden too, so it is known by its title alone: Headcount {res.cold.firstPick}% first pick and {res.cold.top3}% top 3; keyword search on titles {res.keywordCold.firstPick}% and {res.keywordCold.top3}%.</p>
            <p className="muted">When Headcount says very likely it was right {res.byWord['very likely'].right} of {res.byWord['very likely'].n} times.{sample && ` Over all ${evidence.selftest.every.n} closed requests of the sample it was right ${evidence.selftest.every.byWord['very likely'].right} of ${evidence.selftest.every.byWord['very likely'].n} times.`}</p>
            {sample && <p className="sample-tag" style={{ marginTop: 8 }}><span className="lozenge info">Sample</span> Tested on closed requests from jira.atlassian.com that the sample loaded with their links.</p>}
          </div>
          <details className="group misses" style={{ marginTop: 24 }}>
            <summary>See {res.misses.length === 1 ? 'the 1 miss' : `all ${res.misses.length} misses`}, {res.misses.filter((m) => m.inTop3).length} of them with the right idea in the top 3</summary>
            <p className="muted">Where the first pick was not the idea the team linked.</p>
            <table className="data">
              <thead><tr><th>Request</th><th>Headcount picked</th><th>The team linked</th></tr></thead>
              <tbody>
                {res.misses.map((m) => (
                  <tr key={m.request}>
                    <td>{sample ? <a href={m.url ?? SOURCE + m.request} target="_blank" rel="noreferrer">{m.request}</a> : <b>{m.request}</b>}<div>{m.title}</div></td>
                    <td>{m.picked ? <>{sample ? <a href={SOURCE + m.picked.key} target="_blank" rel="noreferrer">{m.picked.key}</a> : <b>{m.picked.key}</b>}<div>{m.picked.title}</div></> : <span className="muted">No match</span>} {m.inTop3 && <span className="lozenge success">In top 3</span>}</td>
                    <td>{sample ? <a href={SOURCE + m.truth.key} target="_blank" rel="noreferrer">{m.truth.key}</a> : <b>{m.truth.key}</b>}<div>{m.truth.title}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {res.misses.length === 0 && <p className="muted">No misses.</p>}
          </details>
        </>
      )}
    </div>
  );
}
