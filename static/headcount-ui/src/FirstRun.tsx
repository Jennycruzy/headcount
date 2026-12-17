import { useState } from 'react';
import { Config, TypePicker } from './TypePicker';

export function FirstRun({ project, busy, error, onSample, onOwn }: { project: string; busy: boolean; error: string | null; onSample: () => void; onOwn: (projects: string[], config: Config | null) => void }) {
  const [own, setOwn] = useState(project);
  const [config, setConfig] = useState<Config | null>(null);
  const first = own.split(/[\s,]+/).filter(Boolean)[0] ?? '';
  return (
    <div>
      <div className="head"><div><h1>See how many people asked for each idea</h1><p>Headcount counts the people behind every idea in {project}, including the ones who asked in closed requests nobody counted. You approve every match.</p></div></div>
      {error && <div className="banner error" role="alert"><div className="grow"><strong>{error}</strong></div></div>}
      <div className="firstrun">
        <section className="card choice" aria-labelledby="c1">
          <h2 id="c1">Load the sample backlog</h2>
          <p className="muted">302 real feature ideas from Atlassian's public tracker with the closed requests that were merged into them, and 30 new requests to match.</p>
          <ul><li>Created in {project} as ordinary issues, labelled <b>sample</b></li><li>Every issue links to its public source</li><li>Watch the Map build, then press Recover</li></ul>
          <button className="btn primary" onClick={onSample} disabled={busy}>{busy ? 'Starting…' : 'Load sample backlog'}</button>
        </section>
        <section className="card choice" aria-labelledby="c2">
          <h2 id="c2">Use my backlog</h2>
          <p className="muted">Count the ideas already in your project. Headcount picks which issue types are ideas and which are requests from your project. You see the choice and can change it.</p>
          <div className="field"><label htmlFor="proj">Project key</label><input id="proj" value={own} onChange={(e) => setOwn(e.target.value.toUpperCase())} style={{ maxWidth: 160 }} /></div>
          <TypePicker project={first} onChange={setConfig} />
          <button className="btn" onClick={() => onOwn(own.split(/[\s,]+/).filter(Boolean), config)} disabled={busy || !own.trim() || !config}>Use my backlog</button>
        </section>
      </div>
    </div>
  );
}
