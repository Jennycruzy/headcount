import { useState } from 'react';
import evidence from './generated/evidence-ui.json';
import { call } from './api';
import { scoreNote } from './logic';

type Match = { matches: { id: string; key: string; title: string; score: number }[]; confidence: string; noMatch: boolean; ideas: number; tookMs: number };
const WORD: Record<string, string> = { 'very likely': 'Very likely', likely: 'Likely', check: 'Check', 'no match': 'No match' };
const pc = (x: number | null) => (x === null ? 'n/a' : `${x}%`);
const cell = (w: { requests: number; right: number; precision: number | null }) => (w.requests ? `${w.right} of ${w.requests} (${pc(w.precision)})` : 'none');

const st = evidence.selftest;
const share = (w: { n: number; right: number }) => `${w.right} of ${w.n} (${Math.round((100 * w.right) / w.n)}%)`;
const sourcesAll = evidence.sets.reduce((a, s) => a + s.source.requests, 0);
const sourcesMissing = sourcesAll - evidence.sets.reduce((a, s) => a + s.source.linked, 0);

export function HowWeKnow() {
  const [title, setTitle] = useState('Dark mode for the Jira mobile app on Android');
  const [res, setRes] = useState<Match | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true); setError(null);
    try { setRes(await call<Match>('match', { title }) as unknown as Match); } catch { setError('The matcher took too long on this request. Press Try it to run it again.'); }
    setBusy(false);
  };
  const t = evidence.tradeoff.find((x) => x.chosen);
  return (
    <div>
      <div className="head"><div><h2>How we know</h2><p>Every number on this page is written by one command from the test files in the repository. Each test uses real requests from public trackers, checked against a locked answer key.</p></div></div>

      <h3>First pick and top 3</h3>
      <p className="muted" style={{ margin: '4px 0 8px' }}>The hard number sits next to the strong one: first pick for every request, and how often the matcher is right when it says "very likely".</p>
      <table className="data">
        <thead><tr><th>Test</th><th>Ideas</th><th>Requests with an idea</th><th>First pick</th><th>Top 3</th><th>Keyword search first pick</th><th>Right when "very likely"</th></tr></thead>
        <tbody>
          {evidence.sets.map((s) => (
            <tr key={s.name}>
              <td><a href={s.source.url} target="_blank" rel="noreferrer" aria-label={`${s.label}: open its ${s.source.linked} requests on ${s.tracker}`}>{s.label}</a></td><td>{s.ideas.toLocaleString('en-US')}</td><td>{s.withIdea}</td>
              <td><b>{pc(s.firstPick)}</b></td><td>{pc(s.top3)}</td><td>{pc(s.keywordFirstPick)}</td><td>{cell(s.byConfidence['very likely'])}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="muted" style={{ marginTop: 8 }}>Each name opens that test's requests on its public tracker{sourcesMissing ? `; ${sourcesMissing} of the ${sourcesAll} have no public key on file and are not in the links` : ''}. These tests give few "very likely" answers. Over all {st.every.n} closed requests of the sample it was right <b>{share(st.every.byWord['very likely'])}</b>.</p>

      <h3 style={{ marginTop: 24 }}>Self-test on the sample</h3>
      <p className="muted" style={{ margin: '4px 0 8px' }}>{evidence.selftest.n} closed requests from the sample picked by a fixed rule and replayed in the order they were filed. Each is matched using only the links that existed before it was filed; keyword search gets the same text. Written by <code>npm run selftest-sample</code> into <code>evidence/selftest.json</code>.</p>
      <table className="data">
        <thead><tr><th>Search</th><th>First pick</th><th>Top 3</th></tr></thead>
        <tbody>
          <tr><td><b>Headcount, as it would have happened</b></td><td><b>{evidence.selftest.replay.firstPick}%</b> ({evidence.selftest.replay.firstPickCount} of {evidence.selftest.n})</td><td>{evidence.selftest.replay.top3}% ({evidence.selftest.replay.top3Count} of {evidence.selftest.n})</td></tr>
          <tr><td>Keyword search, same text</td><td>{evidence.selftest.keyword.firstPick}% ({evidence.selftest.keyword.firstPickCount} of {evidence.selftest.n})</td><td>{evidence.selftest.keyword.top3}% ({evidence.selftest.keyword.top3Count} of {evidence.selftest.n})</td></tr>
          <tr><td>Headcount, harder run</td><td>{evidence.selftest.cold.firstPick}% ({evidence.selftest.cold.firstPickCount} of {evidence.selftest.n})</td><td>{evidence.selftest.cold.top3}% ({evidence.selftest.cold.top3Count} of {evidence.selftest.n})</td></tr>
          <tr><td>Keyword search, harder run</td><td>{evidence.selftest.keywordCold.firstPick}% ({evidence.selftest.keywordCold.firstPickCount} of {evidence.selftest.n})</td><td>{evidence.selftest.keywordCold.top3}% ({evidence.selftest.keywordCold.top3Count} of {evidence.selftest.n})</td></tr>
        </tbody>
      </table>
      <p className="muted" style={{ marginTop: 8 }}>{evidence.selftest.misses} misses, {evidence.selftest.inTop3} of them with the right idea in the top 3; the Self-test tab lists every one. In the harder run the past requests of the right idea are hidden too, so it is known by its title alone.</p>

      <h3 style={{ marginTop: 24 }}>When a word is right, on the sample</h3>
      <p className="muted" style={{ margin: '4px 0 8px' }}>Right means the first pick is the idea the public tracker closed the request into. The queue cards are held back from the sample; the misses among them stay in the queue for you to see.</p>
      <table className="data">
        <thead><tr><th>Requests</th><th>Very likely</th><th>Likely</th><th>Check</th></tr></thead>
        <tbody>
          <tr><td><b>All {st.every.n} closed requests, replayed</b></td><td><b>{share(st.every.byWord['very likely'])}</b></td><td>{share(st.every.byWord.likely)}</td><td>{share(st.every.byWord.check)}</td></tr>
          <tr><td>The {st.n} the Self-test tab replays</td><td>{share(st.byWord['very likely'])}</td><td>{share(st.byWord.likely)}</td><td>{share(st.byWord.check)}</td></tr>
          <tr><td>The {st.queue.n} Morning queue cards with a public answer</td><td>{share(st.queue.byWord['very likely'])}</td><td>{share(st.queue.byWord.likely)}</td><td>{share(st.queue.byWord.check)}</td></tr>
        </tbody>
      </table>

      <div className="two group">
        <div>
          <h3>Each word, measured</h3>
          <table className="data">
            <thead><tr><th>Test</th><th>Likely</th><th>Check</th></tr></thead>
            <tbody>{evidence.sets.map((s) => <tr key={s.name}><td>{s.label}</td><td>{cell(s.byConfidence.likely)}</td><td>{cell(s.byConfidence.check)}</td></tr>)}</tbody>
          </table>
          <p className="muted" style={{ marginTop: 8 }}>"Very likely" and "likely" each need a wide gap to the second idea and a high top score. The lines were chosen on half of the requests and checked on the other half.</p>
        </div>
        <div>
          <h3>When there is no idea</h3>
          <table className="data">
            <thead><tr><th>Rule</th><th>Requests with no idea, refused</th><th>Right picks refused</th></tr></thead>
            <tbody>{evidence.tradeoff.map((r) => <tr key={r.label} style={r.chosen ? { fontWeight: 600 } : undefined}><td>{r.label}</td><td>{r.heldOut.refused} of {r.heldOut.noIdea}</td><td>{r.heldOut.rightRefused} of {r.heldOut.right}</td></tr>)}</tbody>
          </table>
          {t && <p className="muted" style={{ marginTop: 8 }}>The chosen rule says "no match" when the top score is low or the first idea barely leads the next four. Counted on the half of the requests that was not used to choose it.</p>}
        </div>
      </div>

      <div className="group">
        <h3>Try your own request</h3>
        <p className="muted" style={{ margin: '4px 0 8px' }}>Runs the matcher in this app against the 302 sample ideas. A request with no idea there should say "check" or "no match", never "likely".</p>
        <div className="try">
          <div className="field"><label htmlFor="req">Request</label><input id="req" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && title.trim()) run(); }} /></div>
          <div><button className="btn primary" onClick={run} disabled={busy || !title.trim()}>{busy ? 'Reading the sample' : 'Try it'}</button></div>
          {error && <div className="banner error" role="alert"><div className="grow"><strong>{error}</strong></div></div>}
          {res && (
            <div className="card" aria-live="polite">
              <p><b>{WORD[res.confidence]}</b> <span className="muted">in {res.tookMs} ms over {res.ideas} ideas</span></p>
              <ol style={{ paddingLeft: 20, margin: '8px 0 0' }}>
                {res.matches.slice(0, 3).map((m) => <li key={m.id}><a href={`https://jira.atlassian.com/browse/${m.key}`} target="_blank" rel="noreferrer">{m.key}</a> {m.title} <span className="muted num">{m.score.toFixed(2)}</span></li>)}
              </ol>
              <p className="muted" style={{ marginTop: 8 }}>{scoreNote(evidence.matcher.keywordWeight)}</p>
            </div>
          )}
        </div>
      </div>

      <div className="group">
        <h3>Method in plain words</h3>
        <ol>
          <li>Each test hides the right idea from the matcher and asks it to find the idea for a real request.</li>
          <li>The matcher scores every idea two ways: shared words, and meaning (the {evidence.model} model, running inside this app).</li>
          <li>The answers are locked by a hash before any run. The texts are fetched from the public trackers and each one is checked against its hash.</li>
          <li>Keyword search is the search a person has today: words in idea titles only.</li>
        </ol>
      </div>
    </div>
  );
}
