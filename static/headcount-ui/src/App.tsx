import { useCallback, useEffect, useMemo, useState } from 'react';
import { call, Counts, Job, LoadStatus, Workspace } from './api';
import { FirstRun } from './FirstRun';
import { HowWeKnow } from './HowWeKnow';
import { MapScreen } from './MapScreen';
import { Panel } from './Panel';
import { Queue } from './Queue';
import { Repeats } from './Repeats';
import { SelfTest } from './SelfTest';
import { Settings } from './Settings';
import { Admin } from './Admin';
import { TopDemand } from './TopDemand';
import { screenFor, MacroContext } from './logic';
import { PICK_SPACE } from './decide';
import { Cluster, Dataset, SAMPLE } from './model';
import { Config } from './TypePicker';

type Tab = 'map' | 'queue' | 'repeats' | 'selftest' | 'how' | 'settings';
type Context = { extension?: { type?: string; issue?: { key?: string }; project?: { key?: string } } & MacroContext };
const TABS: [Tab, string][] = [['map', 'Demand Map'], ['queue', 'Morning queue'], ['repeats', 'Repeat ideas'], ['selftest', 'Self-test'], ['how', 'How we know'], ['settings', 'Settings']];

export function App({ context }: { context: Context }) {
  const ext = context.extension;
  const screen = screenFor(ext);
  if (screen === 'panel' && ext?.issue?.key) return <div className="page" style={{ padding: 0 }}><Panel issueKey={ext.issue.key} /></div>;
  if (screen === 'admin') return <Admin />;
  if (screen === 'macro' && ext) return <TopDemand ext={ext} />;
  return <Page project={ext?.project?.key ?? 'this project'} initialTab={new URLSearchParams(location.search).get('tab') as Tab | null} />;
}

async function waitFor(id: string, tries = 160): Promise<Job> {
  let job = { id, state: 'queued' } as Job;
  for (let n = 0; n < tries && job.state !== 'done' && job.state !== 'failed'; n++) {
    await new Promise((res) => setTimeout(res, 1500));
    const s = await call<{ job: Job }>('jobStatus', { id });
    if (s.ok && s.job) job = s.job;
  }
  return job;
}

function Page({ project, initialTab }: { project: string; initialTab: Tab | null }) {
  const [ws, setWs] = useState<Workspace | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [tab, setTab] = useState<Tab>(initialTab ?? 'map');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [own, setOwn] = useState<Dataset | null>(null);
  const [counting, setCounting] = useState(false);
  const [settingsNote, setSettingsNote] = useState<string | null>(null); // why a button on the Map opened Settings

  const refresh = useCallback(async () => {
    const r = await call<Omit<Workspace, 'load'> & { load: Workspace['load'] }>('workspace');
    if (!r.ok) { setError(r.message); return; }
    setWs(r as unknown as Workspace);
    if (r.mode) { const c = await call<Counts>('counts'); if (c.ok) setCounts(c); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const load = ws && ws.load.ok ? (ws.load as unknown as LoadStatus) : null;
  const running = load?.state === 'running';
  useEffect(() => {
    if (!running) return;
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [running, refresh]);

  const buildOwn = useCallback(async () => {
    const [c, l] = await Promise.all([call<Counts>('counts'), call<{ points: { key: string; title: string; x: number; y: number; c: number }[]; clusters: Cluster[] }>('layout')]);
    if (!c.ok) { setError(c.message); return; }
    if (!l.ok) { setError(l.message); return; }
    const by = new Map(c.ideas.map((i) => [i.key, i]));
    const today = new Date().toISOString().slice(0, 10);
    setCounts(c);
    setOwn({
      sample: false, fetched: today, incoming: [], clusters: l.clusters, example: null,
      ideas: l.points.filter((p) => by.has(p.key)).map((p) => { const r = by.get(p.key)!; return { k: p.key, t: p.title, x: p.x, y: p.y, c: p.c, status: '', created: today, votes: r.votes, own: r.own, people: r.people, votesNotCounted: r.votesNotCounted, closed: r.closed, reqs: [] }; }),
    });
  }, []);
  useEffect(() => { if (ws?.mode === 'own' && counts?.lastRecover) buildOwn(); }, [ws?.mode, counts?.lastRecover?.id]); // eslint-disable-line

  const startSample = async () => {
    setBusy(true); setError(null);
    const r = await call('startSample');
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    await refresh();
  };
  const startOwn = async (projects: string[], config: Config | null) => {
    setBusy(true); setError(null);
    const r = await call<{ job: Job }>('useMyBacklog', { projects, config });
    if (!r.ok) { setBusy(false); setError(r.message); return; }
    const job = await waitFor(r.job.id);
    setBusy(false);
    if (job.state === 'failed') { setError(job.error?.message ?? 'Headcount could not read your ideas. Press Retry.'); return; }
    await refresh();
  };
  const countOwn = async () => {
    setCounting(true); setError(null);
    const r = await call<{ job: Job }>('startRecover');
    if (!r.ok) { setCounting(false); setError(r.message); return; }
    const job = await waitFor(r.job.id);
    setCounting(false);
    if (job.state === 'failed') setError(job.error?.message ?? 'Counting stopped. Press Retry.');
    await refresh();
  };

  const sampleMode = ws?.mode === 'sample';
  const keyOf = useMemo(() => {
    const m = new Map((counts?.ideas ?? []).filter((i) => i.source).map((i) => [i.source as string, i.key]));
    return (source: string) => m.get(source) ?? source;
  }, [counts]);
  const sourceOf = useMemo(() => {
    const m = new Map((counts?.ideas ?? []).filter((i) => i.source).map((i) => [i.key, i.source as string]));
    return (key: string) => m.get(key) ?? key;
  }, [counts]);
  const titleOf = (key: string) => SAMPLE.ideas.find((i) => i.k === sourceOf(key))?.t ?? '';

  if (!ws && !error) return <main className="page" aria-busy="true"><div className="skeleton" style={{ width: '40%', height: 28, marginBottom: 12 }} /><div className="skeleton" style={{ width: '60%' }} /></main>;
  if (!ws) return <main className="page"><div className="banner error" role="alert"><div className="grow"><strong>{error}</strong></div><button className="btn" onClick={refresh}>Retry</button></div></main>;

  if (!ws.mode) {
    return <main className="page"><FirstRun project={ws.project} busy={busy} error={error} onSample={startSample} onOwn={startOwn} /></main>;
  }

  return (
    <main className="page">
      <div className="head">
        <div>
          <h1>Headcount</h1>
          <p>{sampleMode ? <>The people behind each idea in {ws.project}, including those on requests already closed. <span className="sample-tag"><span className="lozenge info">Sample</span> 302 real public ideas from jira.atlassian.com.</span></> : `How many people asked for each idea in ${ws.project}.`}</p>
        </div>
      </div>
      {error && <div className="banner error" role="alert"><div className="grow"><strong>{error}</strong></div><button className="btn" onClick={() => { setError(null); refresh(); }}>Retry</button></div>}
      {!sampleMode && counts?.notes?.people && <div className="banner" role="status"><div className="grow"><strong>{counts.notes.people}</strong></div></div>}
      {!sampleMode && counts?.notes?.ranking && <div className="banner" role="status"><div className="grow"><strong>{counts.notes.ranking}</strong>Add ideas, or change which issue types count as ideas in Settings.</div></div>}
      {load && load.state === 'done' && (load.errorCount ?? 0) > 0 && <div className="banner error" role="alert"><div className="grow"><strong>{load.errorCount} sample issues were not written.</strong>{load.errors?.[0]?.message} Press Load sample backlog again; it skips what exists.</div><button className="btn" onClick={startSample}>Load sample backlog</button></div>}
      <div className="tabs" role="tablist" aria-label="Headcount">
        {TABS.map(([id, label]) => <button key={id} role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls="view" className="tab" onClick={() => { setSettingsNote(null); setTab(id); }}>{label}</button>)}
      </div>
      <div id="view" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'map' && (sampleMode || own
          ? <MapScreen data={sampleMode ? SAMPLE : own!} load={sampleMode ? load : null} counts={counts} jiraKey={keyOf} project={ws.project} onOpenQueue={() => setTab('queue')} onNeedSpace={() => { setSettingsNote(PICK_SPACE); setTab('settings'); }} onCounted={refresh} initialRecovered={!sampleMode} />
          : <div className="card"><h2>Count your ideas</h2><p className="muted" style={{ margin: '4px 0 12px' }}>Headcount has read your ideas. Press Count to find the people behind each one. It takes a minute on a large backlog.</p><button className="btn primary" onClick={countOwn} disabled={counting}>{counting ? 'Counting…' : 'Count my backlog'}</button></div>)}
        {tab === 'queue' && <Queue sample={!!sampleMode} ideaTitle={titleOf} />}
        {tab === 'repeats' && <Repeats sample={!!sampleMode} />}
        {tab === 'selftest' && <SelfTest sample={!!sampleMode} note={counts?.notes?.selftest ?? null} />}
        {tab === 'how' && <HowWeKnow />}
        {tab === 'settings' && <Settings why={settingsNote} own={!sampleMode} project={ws.project} config={counts?.config ?? null} />}
      </div>
    </main>
  );
}
