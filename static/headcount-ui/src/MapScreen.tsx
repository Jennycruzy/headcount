import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call, Counts, Job, LoadStatus } from './api';
import { DemandMap, MapDot, MapIdea, MapMark, Lane } from './DemandMap';
import { DecideActions } from './Decide';
import { countsState, whyRecover } from './decide';
import { IdeaDrawer, Drawer } from './Evidence';
import { Payoff } from './Payoff';
import { Dataset, SOURCE, T1, Unit, biggestClimbs, bornOf, closedCounts, dateAt, plural, ranking, topChanges, valueOf } from './model';

const ROW = 40;
const RECOVER_MS = 3200;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

type Props = {
  data: Dataset;
  load: LoadStatus | null;
  counts: Counts | null;
  jiraKey: (source: string) => string;
  project: string;
  onOpenQueue: () => void;
  onNeedSpace: () => void;
  onCounted: () => void;
  initialRecovered?: boolean;
  preset?: { unit?: Unit; now?: number; recover?: number };
};

export function MapScreen({ data: DATA, load, counts, jiraKey, project, onOpenQueue, onNeedSpace, onCounted, initialRecovered, preset }: Props) {
  const reduced = reducedMotion();
  const [unit, setUnit] = useState<Unit>(preset?.unit ?? 'people');
  const [recover, setRecover] = useState(preset?.recover ?? (initialRecovered ? 1 : 0));
  const [now, setNow] = useState(preset?.now ?? 1);
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [sources, setSources] = useState<null | 'requests' | 'people' | 'votes' | 'chains'>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const raf = useRef(0);
  // The list marks what entered the top 10 only after Recover is pressed here, never when it opens on counts that already exist.
  const pressedRecover = useRef(false);
  const recovered = recover >= 0.7;
  const done = recover >= 1;

  // The backend may already have counted this project.
  useEffect(() => { if (counts?.lastRecover && recover === 0) setRecover(1); }, [counts]); // eslint-disable-line

  const ideas: MapIdea[] = useMemo(() => {
    const maxP = Math.max(...DATA.ideas.map((i) => i.people));
    void maxP;
    return DATA.ideas.map((i) => ({ k: i.k, t: i.t, x: i.x, y: i.y, born: bornOf(i.created), p0: i.own, p1: i.people, v0: i.votes, v1: i.votes + i.votesNotCounted }));
  }, [DATA]);
  const dots: MapDot[] = useMemo(() => {
    const out: MapDot[] = [];
    const total = DATA.ideas.reduce((a, i) => a + i.reqs.length, 0) + DATA.incoming.length;
    let order = 0;
    DATA.ideas.forEach((i, n) => i.reqs.forEach((r) => { out.push({ idea: n, kind: r.depth > 1 ? 2 : 0, born: bornOf(r.d), order: order++ / total }); }));
    DATA.incoming.forEach((r, n) => out.push({ idea: -1, kind: 1, born: bornOf(r.d), order: (order + n) / total }));
    return out;
  }, [DATA]);
  const lanes: Lane[] = useMemo(() => {
    const { direct, chain } = closedCounts(DATA.ideas);
    const state = recover >= 1 ? 'counted' : 'not counted';
    return [
      { kind: 0, label: 'Closed into an idea', count: direct, note: `requests, ${state}` },
      { kind: 2, label: 'Closed into a closed request', count: chain, note: `requests, ${state}` },
      { kind: 1, label: 'Incoming', count: DATA.incoming.length, note: 'requests, in the queue' },
    ];
  }, [DATA, recover >= 1]); // eslint-disable-line

  const rows = useMemo(() => ranking(DATA.ideas, unit, recovered, now), [unit, recovered, now]);
  const rankOf = useMemo(() => new Map(rows.map((r) => [r.idea.k, r.rank - 1])), [rows]);
  const topIdx = useMemo(() => rows.slice(0, 3).map((r) => DATA.ideas.findIndex((i) => i.k === r.idea.k)), [rows]);
  const unitName = unit === 'people' ? 'people' : 'votes';
  const climbs = useMemo(() => biggestClimbs(DATA.ideas, 5), [DATA]);
  const top = useMemo(() => topChanges(DATA.ideas), [DATA]);
  const exampleIdx = useMemo(() => (DATA.example ? DATA.ideas.findIndex((i) => i.k === DATA.example) : -1), [DATA]);
  const example = exampleIdx >= 0 ? DATA.ideas[exampleIdx] : null;
  const [payoffHidden, setPayoffHidden] = useState(false);
  // The example label would compete with the result panel, so it waits until the panel is closed.
  const marks: MapMark[] = useMemo(() => (recovered && payoffHidden && example ? [{ idx: exampleIdx, text: `Example: ${example.k}, ${plural(example.people, 'person', 'people')}` }] : []), [recovered, payoffHidden, example, exampleIdx]);
  const [focus, setFocus] = useState<string | null>(null);
  const lead = top.entered[0] ?? top.climbed[0] ?? climbs[0] ?? null;
  const decideEl = useRef<HTMLElement>(null);
  const rowsEl = useRef<HTMLDivElement>(null);

  const loadShare = load && load.state !== 'none' ? Math.min(1, (load.created ?? 0) / Math.max(1, load.total)) : 1;

  const startRecover = useCallback(async () => {
    pressedRecover.current = true;
    setPayoffHidden(false);
    setPlaying(false); setNow(1); // counts are for today, so leave the time-lapse first
    setBanner(null);
    if (reduced) setRecover(1);
    else {
      const t0 = performance.now();
      const step = (t: number) => {
        const f = Math.min(1, (t - t0) / RECOVER_MS);
        setRecover(f);
        if (f < 1) raf.current = requestAnimationFrame(step);
      };
      raf.current = requestAnimationFrame(step);
    }
    const r = await call<{ job: Job }>('startRecover');
    if (!r.ok) { setBanner(r.message); return; }
    setJob(r.job);
  }, [reduced]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  // When Recover finishes, keep the top of the list in view and mark the idea that entered it.
  useEffect(() => {
    if (!done || !pressedRecover.current || !lead || unit !== 'people') return;
    const key = lead.idea.k;
    setFocus(key);
    const at = rows.findIndex((r) => r.idea.k === key);
    const el = rowsEl.current;
    if (el && at >= 0) el.scrollTo({ top: Math.max(0, (at + 1) * ROW - el.clientHeight), behavior: reduced ? 'auto' : 'smooth' });
  }, [done]); // eslint-disable-line
  useEffect(() => {
    if (!job || job.state === 'done' || job.state === 'failed') return;
    const t = setInterval(async () => {
      const r = await call<{ job: Job }>('jobStatus', { id: job.id });
      if (r.ok && r.job) { setJob(r.job); if (r.job.state === 'done') onCounted(); if (r.job.state === 'failed' && r.job.error) setBanner(r.job.error.message); if (r.job.state === 'done' && r.job.result && (r.job.result as { code?: string }).code === 'H003') setBanner('This idea\'s count field didn\'t save. We kept the count in HEADCOUNT; press Retry to write it again.'); }
    }, 1500);
    return () => clearInterval(t);
  }, [job]);

  // Time-lapse
  useEffect(() => {
    if (!playing) return;
    if (reduced) { setPlaying(false); return; }
    let f = now >= 1 ? 0 : now; let last = performance.now(); let id = 0;
    const step = (t: number) => {
      f = Math.min(1, f + (t - last) / 14000); last = t; setNow(f);
      if (f < 1) id = requestAnimationFrame(step); else setPlaying(false);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [playing]); // eslint-disable-line

  const added = useMemo(() => ({
    requests: closedCounts(DATA.ideas).all,
    people: DATA.ideas.reduce((a, i) => a + i.people - i.own, 0),
    votes: DATA.ideas.reduce((a, i) => a + i.votesNotCounted, 0),
    chains: closedCounts(DATA.ideas).chain,
  }), [DATA]);
  const moved = useMemo(() => ranking(DATA.ideas, 'people', true).filter((r) => r.was - r.rank >= 10).length, [DATA]);
  const writing = !!job && job.state !== 'done' && job.state !== 'failed';
  const statusText = job
    ? job.state === 'done' ? 'Counts are written to your Jira issues.' : job.state === 'failed' ? 'The write to Jira stopped.' : 'Writing counts to your Jira issues'
    : null;

  return (
    <div>
      {banner && <div className="banner error" role="alert"><div className="grow"><strong>{banner}</strong></div><button className="btn" onClick={startRecover}>Retry</button></div>}
      {load && load.state === 'running' && <div className="banner" role="status"><div className="grow"><strong>Loading the sample backlog into this project</strong>{(load.created ?? 0).toLocaleString('en-US')} of {load.total.toLocaleString('en-US')} issues written. The Map shows the real public data while Jira catches up.</div></div>}
      <div className="mapwrap">
        <div className="mapcol">
          <DemandMap
            ideas={ideas} dots={dots} recover={recover} unit={unit} now={now} load={loadShare} reduced={reduced}
            labelIdx={topIdx} labelText={(i) => `${ideas[i].t.length > 34 ? ideas[i].t.slice(0, 33) + '…' : ideas[i].t}`}
            onPick={(i) => setOpen(DATA.ideas[i].k)} clusters={DATA.clusters} marks={marks} lanes={lanes}
          />
          <div className="mapbar">
            {done
              ? <span className="lozenge success done-tag">Recovered</span>
              : <button className={`dark-btn lamp${recover > 0 ? ' busy' : ''}`} onClick={startRecover} disabled={recover > 0 && recover < 1} aria-busy={recover > 0}>{recover > 0 ? 'Recovering…' : 'Recover'}</button>}
            {recover === 0 && <span className="why">{whyRecover(added.requests)}</span>}
            {done && <button className="dark-btn" onClick={startRecover} disabled={writing}>{writing ? 'Counting…' : 'Count again'}</button>}
            {done && payoffHidden && lead && unit === 'people' && <button className="dark-btn" onClick={() => setPayoffHidden(false)}>Show what changed</button>}
            <div className="seg" role="group" aria-label="Count by">
              <button aria-pressed={unit === 'people'} onClick={() => setUnit('people')}>People</button>
              <button aria-pressed={unit === 'votes'} onClick={() => setUnit('votes')}>Votes</button>
            </div>
            <span className="legend"><span className="sizes" aria-hidden="true">{[10, 50, 200].map((n) => <i key={n} style={{ width: Math.min(16, Math.max(4, 3 + Math.sqrt(n) * 0.9)), height: Math.min(16, Math.max(4, 3 + Math.sqrt(n) * 0.9)) }} />)}</span>{unit === 'people' ? 'Size shows people: 10, 50, 200' : 'Bigger lamp, more votes'}</span>
          </div>
          {done && lead && unit === 'people' && now >= 1 && !payoffHidden && (
            <Payoff lead={lead} isNew={top.entered.length > 0} sample={DATA.sample} reduced={reduced} animate={pressedRecover.current}
              onWhoAsked={() => setOpen(lead.idea.k)} onClose={() => setPayoffHidden(true)}
              onShare={() => decideEl.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' })} />
          )}
          <div className="hud">
            <label className="range">
              <button className="dark-btn" onClick={() => setPlaying((p) => !p)} disabled={reduced} aria-label={playing ? 'Pause the time-lapse' : 'Play the time-lapse'}>{playing ? 'Pause' : 'Play'}</button>
              <input type="range" min={0} max={1000} value={Math.round(now * 1000)} onChange={(e) => { setPlaying(false); setNow(+e.target.value / 1000); }} aria-label="Time-lapse date" />
              <output>{now >= 1 ? 'Today' : dateAt(now).toISOString().slice(0, 7)}</output>
            </label>
            <span className="sample-tag" style={{ color: 'var(--hc-muted)' }}>{DATA.sample ? <><span className="lozenge info">Sample</span> Real public data from jira.atlassian.com, read {DATA.fetched}.</> : <>Your backlog, counted {DATA.fetched}.</>}</span>
          </div>
        </div>
        <section className="list" aria-label="Ranked ideas">
          <header>
            <h3>Ranked by {unitName}</h3>
            <p>{recovered ? `${moved} ideas moved up 10 places or more once closed requests were counted. +N found is the people Recover found in closed requests.` : 'Press Recover to add the people on closed requests.'}</p>
          </header>
          <div className="rows" ref={rowsEl}>
            <div className="inner" style={{ height: rows.length * ROW }}>
              {rows.map((r) => {
                const change = r.was - r.rank;
                const found = r.idea.people - r.idea.own;
                return (
                  <button
                    key={r.idea.k} data-k={r.idea.k} className={`row${focus === r.idea.k ? ' focus' : ''}`} style={{ transform: `translateY(${(rankOf.get(r.idea.k) ?? 0) * ROW}px)` }}
                    onClick={() => { setFocus(null); setOpen(r.idea.k); }} aria-label={`${r.rank}. ${r.idea.t}, ${plural(r.value, unit === 'people' ? 'person' : 'vote', unit === 'people' ? 'people' : 'votes')}${recovered && found > 0 && unit === 'people' ? `, ${found} found by Recover` : ''}. Open the evidence.`}
                  >
                    <span className="r">{r.rank}{recovered && change > 0 && <small className="up">▲{change}</small>}</span>
                    <span className="t">{r.idea.t}<small>{r.idea.k}{focus === r.idea.k && (r.was > 10 && r.rank <= 10 ? ` · new, was #${r.was}` : ` · was #${r.was}`)}</small></span>
                    <span className="v">{r.value.toLocaleString('en-US')}<small>{unit === 'people' ? `${valueOf(r.idea, 'votes', recovered).toLocaleString('en-US')} votes` : `${r.idea.people} people`}</small></span>
                    <span className="f">{recovered && unit === 'people' && found > 0 ? <>+{found}<small>found</small></> : ''}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <footer>{rows.length} ideas. {DATA.sample && <a href={`${SOURCE}JRACLOUD-87269`} target="_blank" rel="noreferrer">Example source: JRACLOUD-87269</a>}</footer>
        </section>
      </div>

      {done && (top.entered.length > 0 || top.climbed.length > 0) && (
        <section className="card decide" ref={decideEl} aria-label="What changed in your top 10">
          <h3>What changed in your top 10</h3>
          <ul>
            {top.entered.map((c) => (
              <li key={c.idea.k} className="in"><span className="lozenge success">New</span><button className="link" onClick={() => setOpen(c.idea.k)}>{c.idea.t}</button>
                <b className="num">{c.idea.own} → {c.idea.people} people</b><span className="muted num">#{c.was} to #{c.rank}</span></li>
            ))}
            {top.climbed.map((c) => (
              <li key={c.idea.k}><span className="lozenge">Up</span><button className="link" onClick={() => setOpen(c.idea.k)}>{c.idea.t}</button>
                <b className="num">{c.idea.own} → {c.idea.people} people</b><span className="muted num">#{c.was} to #{c.rank}</span></li>
            ))}
            {top.left.map((c) => (
              <li key={c.idea.k}><span className="lozenge warn">Out</span><button className="link" onClick={() => setOpen(c.idea.k)}>{c.idea.t}</button>
                <b className="num">{c.idea.people} people</b><span className="muted num">#{c.was} to #{c.rank}</span></li>
            ))}
          </ul>
          <DecideActions project={project} ideaKey={jiraKey((top.entered[0] ?? top.climbed[0]).idea.k)} counts={countsState(job, !!counts?.lastRecover)} waiting={DATA.incoming.length}
            onWhoAsked={() => setOpen((top.entered[0] ?? top.climbed[0]).idea.k)} onOpenQueue={onOpenQueue} onNeedSpace={onNeedSpace} />
        </section>
      )}
      {done && climbs.length > 0 && (
        <section className="card climbs" aria-label="Biggest climbs">
          <div className="climbs-head"><h3>Biggest climbs</h3><span className="muted">Places gained in the ranked list once closed requests were counted.</span>
            {example && <button className="btn" onClick={() => setOpen(example.k)}>See the example</button>}</div>
          <ol>
            {climbs.map((c) => (
              <li key={c.idea.k}>
                <button onClick={() => setOpen(c.idea.k)} aria-label={`${c.idea.t}, up ${c.was - c.rank} places, ${c.idea.own} to ${c.idea.people} people. Open the evidence.`}>
                  <b className="num up">▲{c.was - c.rank}</b>
                  <span className="ct">{c.idea.t}<small>{c.idea.k}</small></span>
                  <span className="cv num">{c.idea.own} → {c.idea.people} people<small>from #{c.was} to #{c.rank}</small></span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      {done && (
        <>
          <div className="stats" aria-live="polite">
            <div className="card stat"><b><button className="link" onClick={() => setSources('requests')}>{added.requests.toLocaleString('en-US')}</button></b><span>closed requests added to ideas</span></div>
            <div className="card stat"><b><button className="link" onClick={() => setSources('people')}>{added.people.toLocaleString('en-US')}</button></b><span>more people, each counted once per idea</span></div>
            <div className="card stat"><b><button className="link" onClick={() => setSources('votes')}>{added.votes.toLocaleString('en-US')}</button></b><span>votes on closed requests, kept apart from people</span></div>
            <div className="card stat"><b><button className="link" onClick={() => setSources('chains')}>{added.chains}</button></b><span>of them were closed into a request that was itself closed</span></div>
          </div>
          <div className="banner success" style={{ marginTop: 12 }}>
            <div className="grow"><strong>Next: clear the Morning queue.</strong>{DATA.incoming.length} {DATA.sample ? 'new public requests are' : 'requests are'} waiting to be matched to an idea. {statusText}</div>
            <button className="btn primary" onClick={onOpenQueue}>Open the Morning queue</button>
          </div>
        </>
      )}

      {open && <IdeaDrawer source={open} jiraKey={jiraKey(open)} sample={DATA.sample} recovered={recovered} onClose={() => setOpen(null)} />}
      {sources && <SourcesDrawer data={DATA} kind={sources} onClose={() => setSources(null)} />}
    </div>
  );
}

function SourcesDrawer({ data: DATA, kind, onClose }: { data: Dataset; kind: 'requests' | 'people' | 'votes' | 'chains'; onClose: () => void }) {
  const title = { requests: 'Closed requests added', people: 'People added', votes: 'Votes on closed requests', chains: 'Requests closed into another closed request' }[kind];
  const list = useMemo(() => {
    if (kind === 'requests' || kind === 'chains') {
      const all = DATA.ideas.flatMap((i) => i.reqs.map((r) => ({ ...r, idea: i })));
      return all.filter((r) => kind === 'requests' || r.depth > 1).sort((a, b) => b.v - a.v).slice(0, 40).map((r) => ({ key: r.k, label: r.t, sub: `votes ${r.v}, closed into ${r.idea.k}${r.depth > 1 ? ` through ${r.parent}` : ''}`, link: SOURCE + r.k }));
    }
    const all = [...DATA.ideas];
    if (kind === 'people') return all.sort((a, b) => (b.people - b.own) - (a.people - a.own)).slice(0, 40).map((i) => ({ key: i.k, label: i.t, sub: `${i.people - i.own} more people (${i.own} before)`, link: SOURCE + i.k }));
    return all.sort((a, b) => b.votesNotCounted - a.votesNotCounted).slice(0, 40).map((i) => ({ key: i.k, label: i.t, sub: `${i.votesNotCounted} votes on ${plural(i.closed, 'closed request', 'closed requests')}`, link: SOURCE + i.k }));
  }, [DATA, kind]);
  return (
    <Drawer title={title} onClose={onClose}>
      <p className="muted">The 40 biggest sources. Every row links to its public issue on jira.atlassian.com. <span className="lozenge info">Sample</span></p>
      <table className="data"><tbody>{list.map((r) => <tr key={r.key}><td><a href={r.link} target="_blank" rel="noreferrer">{r.key}</a><div>{r.label}</div><div className="muted">{r.sub}</div></td></tr>)}</tbody></table>
    </Drawer>
  );
}

export { valueOf, T1 };
