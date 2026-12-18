import { useEffect, useState } from 'react';
import { call } from './api';
import { JqlCard } from './JqlCard';
import { adminLine } from './logic';

type Overview = { graphConnected: boolean; jql: string; projects: { project: string; mode: string; weeklySpace: string; lastWeekly: null | { week: string; state: string; title: string | null; space: string } }[] };

/** The Jira admin page: where Headcount is set up, whether the graph is connected, the weekly pages and the search help. */
export function Admin() {
  const [o, setO] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { call<Overview>('adminOverview').then((r) => { if (r.ok) setO(r); else setError(r.message); }); }, []);
  return (
    <div className="page">
      <div className="head"><div><h2>Headcount</h2><p>What belongs to the site: where Headcount is set up, the Teamwork Graph and the weekly pages. Each project's own settings are on its Headcount page.</p></div></div>
      {error && <div className="banner error" role="alert"><div className="grow"><strong>{error}</strong></div></div>}
      {!o && !error && <div className="skeleton" style={{ width: '50%' }} />}
      {o && (
        <>
          <div className="card">
            <h3>Teamwork Graph</h3>
            {o.graphConnected
              ? <p><span className="lozenge success">Connected</span> Counts are published so other Atlassian tools can read who asked for what.</p>
              : <p><span className="lozenge">Not connected</span> Press Connect for Headcount in Atlassian Administration, under Connected apps. Counts are kept either way.</p>}
          </div>
          <div className="card" style={{ marginTop: 16 }}>
            <h3>Projects</h3>
            {o.projects.length === 0
              ? <p className="muted">Headcount is not set up in any project yet. Open the Headcount page in a project and choose the sample or your own backlog.</p>
              : <table className="demand-table"><thead><tr><th scope="col">Project</th><th scope="col">Counting</th><th scope="col">Weekly page</th></tr></thead>
                <tbody>{o.projects.map((p) => { const l = adminLine(p); return <tr key={p.project}><td><strong>{p.project}</strong></td><td>{l.counting}</td><td>{l.weekly}</td></tr>; })}</tbody></table>}
          </div>
          <JqlCard jql={o.jql} />
        </>
      )}
    </div>
  );
}
