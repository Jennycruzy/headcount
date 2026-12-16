import { useEffect, useState } from 'react';
import { call, Job, SelfTest as Result } from './api';
import { SOURCE } from './model';

function Bar({ label, value, kw, note }: { label: string; value: number; kw?: boolean; note?: string }) {
  return (
    <div className={`bar${kw ? ' kw' : ''}`}>
      <span>{label}{note && <small className="muted" style={{ display: 'block' }}>{note}</small>}</span>
      <div className="track"><div className="fill" style={{ ['--w' as string]: `${value}%`, width: `${value}%` }} /></div>
      <b className="num">{value}%</b>
    </div>
  );
}

export function SelfTest({ sample }: { sample: boolean }) {
  const [res, setRes] = useState<Result | null>(null);
  const [state, setState] = useState<'loading' | 'idle' | 'running'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => { call<{ result: Result | null }>('lastSelfTest').then((r) => { if (r.ok) setRes(r.result); setState('idle'); }); }, []);

  const run = async () => {
    setState('running'); setError(null);
    const r = await call<{ job: Job }>('startSelfTest');
    if (!r.ok) { setError(r.message); setState('idle'); return; }
    let job = r.job;
    for (let n = 0; n < 150 && job.state !== 'done' && job.state !== 'failed'; n++) {
      await new Promise((res) => setTimeout(res, 1500));
      const s = await call<{ job: Job }>('jobStatus', { id: job.id });
      if (s.ok && s.job) job = s.job;
    }
    if (job.state === 'failed') setError(job.error?.message ?? 'The self-test stopped. Press Run again.');
    else if (job.result) setRes(job.result as unknown as Result);
    setState('idle');
  };

  return (
    <div>
      <div className="head"><div><h2>Test it on your own backlog</h2>
        <p>Headcount hides the links your team already made, finds each request's idea again, and scores itself next to keyword search. It only reads; nothing in Jira changes.</p></div>
        <button className="btn primary" onClick={run} disabled={state !== 'idle'}>{state === 'running' ? 'Testing…' : res ? 'Run again' : 'Run the test'}</button></div>
      {error && <div className="banner error" role="alert"><div className="grow"><strong>{error}</strong></div></div>}
      {state === 'loading' && <div className="skeleton" style={{ width: '40%' }} />}
      {!res && state === 'idle' && <div className="card"><h3>No test has run on this project yet.</h3><p className="muted" style={{ margin: '4px 0 12px' }}>The test uses up to 100 requests that already have an idea. Press Run the test; it takes under a minute.</p></div>}
      {res && (
        <>
          <div className="card">
            <h3>First pick, {res.n} requests</h3>
            <div className="bars">
              <Bar label="Headcount, ideas known by title only" value={res.cold.firstPick} note="Every request taken off its idea. The hard number." />
              <Bar label="Headcount, with your links" value={res.firstPick} note="Only the tested request hidden; its siblings stay." />
              <Bar label="Keyword search" value={res.keywordFirst} kw note="Titles only, the search a person has today." />
            </div>
            <h3 style={{ marginTop: 16 }}>Right answer in the top 3</h3>
            <div className="bars">
              <Bar label="Headcount, title only" value={res.cold.top3} />
              <Bar label="Headcount, with your links" value={res.top3} />
              <Bar label="Keyword search" value={res.keywordTop3} kw />
            </div>
            {sample && <p className="sample-tag"><span className="lozenge info">Sample</span> Tested on closed requests from jira.atlassian.com that the sample loaded with their links.</p>}
          </div>
          <div className="group" style={{ marginTop: 24 }}>
            <h3>{res.misses.length === 1 ? "1 miss" : `${res.misses.length} misses`}</h3>
            <p className="muted">Where the first pick was not the idea the team linked. {res.misses.filter((m) => m.inTop3).length} had the right idea in the top 3.</p>
            <table className="data">
              <thead><tr><th>Request</th><th>Headcount picked</th><th>The team linked</th></tr></thead>
              <tbody>
                {(all ? res.misses : res.misses.slice(0, 10)).map((m) => (
                  <tr key={m.request}>
                    <td><a href={m.url ?? SOURCE + m.request} target="_blank" rel="noreferrer">{m.request}</a><div>{m.title}</div></td>
                    <td>{m.picked ? <><a href={SOURCE + m.picked.key} target="_blank" rel="noreferrer">{m.picked.key}</a><div>{m.picked.title}</div></> : <span className="muted">No match</span>} {m.inTop3 && <span className="lozenge success">In top 3</span>}</td>
                    <td><a href={SOURCE + m.truth.key} target="_blank" rel="noreferrer">{m.truth.key}</a><div>{m.truth.title}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {res.misses.length > 10 && <button className="btn" style={{ marginTop: 8 }} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${res.misses.length}`}</button>}
            {res.misses.length === 0 && <p className="muted">No misses.</p>}
          </div>
        </>
      )}
    </div>
  );
}
