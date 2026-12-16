import { useEffect, useState } from 'react';
import { health, matchRequest, Health, MatchResult } from './api';

const WORDS: Record<string, string> = {
  'very likely': 'Very likely',
  likely: 'Likely',
  check: 'Worth a check',
  'no match': 'No match',
};

export function App() {
  const [info, setInfo] = useState<Health | null>(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<MatchResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    health().then(setInfo).catch(() => setError('Headcount could not start. Reload the page to try again.'));
  }, []);

  async function run() {
    if (!title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await matchRequest(title.trim(), text.trim()));
    } catch {
      setError('The matcher took too long on this request. Press Find the idea to try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <header>
        <h1>Headcount</h1>
        <p className="lede">
          Shows how many people asked for each idea in your backlog. Paste a request to see which idea it belongs to.
        </p>
      </header>

      <section aria-labelledby="try">
        <h2 id="try">Find the idea for a request</h2>
        <label>
          Request title
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Let us choose which notifications we get" />
        </label>
        <label>
          What the person wrote (optional)
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} />
        </label>
        <button onClick={run} disabled={busy || !title.trim()}>
          {busy ? 'Reading the backlog' : 'Find the idea'}
        </button>
        {info && <p className="note">{info.ideas} sample ideas loaded.</p>}
        {error && <p role="alert" className="error">{error}</p>}
      </section>

      {result && (
        <section aria-labelledby="out">
          <h2 id="out">{WORDS[result.confidence]}</h2>
          <ol className="matches">
            {result.matches.map((m) => (
              <li key={m.id}>
                <span className="key">{m.key}</span> {m.title}
                <span className="score">{m.score.toFixed(2)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
