import { useEffect, useState } from 'react';
import { call } from './api';

export type Config = { ideaTypes: string[]; requestTypes: string[]; linkTypes: string[] };
type Shape = { project: string; types: { name: string; subtask: boolean; issues: number }[]; defaults: Config; saved: Config | null; linkTypes: string[]; minIdeas: number; minLinks: number };

const toggle = (list: string[], name: string) => (list.includes(name) ? list.filter((x) => x !== name) : [...list, name]);
const said = (names: string[], none: string) => (names.length ? names.join(', ') : none);

/**
 * Shows which issue types count as ideas and which as requests, and which links count, with the defaults chosen from the
 * project's own issue types. Nothing is hidden: the person sees the choice and can change it.
 */
export function TypePicker({ project, onChange }: { project: string; onChange: (c: Config | null) => void }) {
  const [shape, setShape] = useState<Shape | null>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setShape(null); setCfg(null); setError(null); onChange(null);
    if (!project.trim()) return;
    let live = true;
    call<Shape>('projectShape', { project }).then((r) => {
      if (!live) return;
      if (!r.ok) { setError(r.message); return; }
      const start = r.saved ?? r.defaults;
      const links = start.linkTypes.filter((l) => r.linkTypes.includes(l));
      const next = { ...start, linkTypes: links.length ? links : start.linkTypes };
      setShape(r); setCfg(next); onChange(next);
    });
    return () => { live = false; };
  }, [project]); // eslint-disable-line

  const set = (next: Config) => { setCfg(next); onChange(next); };
  if (error) return <div className="banner error" role="alert"><div className="grow"><strong>{error}</strong></div></div>;
  if (!shape || !cfg) return <div className="skeleton" style={{ width: '70%' }} aria-label="Reading the issue types" />;

  const real = shape.types.filter((t) => !t.subtask);
  const group = (title: string, hint: string, key: 'ideaTypes' | 'requestTypes') => (
    <fieldset className="pick">
      <legend>{title}</legend>
      <p className="muted">{hint}</p>
      {real.map((t) => (
        <label key={t.name} className="check"><input type="checkbox" checked={cfg[key].includes(t.name)} onChange={() => set({ ...cfg, [key]: toggle(cfg[key], t.name) })} /> {t.name} <span className="muted num">{t.issues.toLocaleString('en-US')}</span></label>
      ))}
    </fieldset>
  );

  return (
    <div className="picker">
      <p className="muted">Chosen from the issue types in {shape.project}: ideas are <b>{said(cfg.ideaTypes, 'issues labelled headcount-idea')}</b>; requests are <b>{said(cfg.requestTypes, 'every other type')}</b>. Change them if they are wrong. Any issue labelled <b>headcount-idea</b> is also an idea.</p>
      <div className="picks">
        {group('Ideas', 'What people ask for.', 'ideaTypes')}
        {group('Requests', 'What the people write. None ticked means every other type.', 'requestTypes')}
        <fieldset className="pick">
          <legend>Links that count</legend>
          <p className="muted">A request linked to an idea with one of these counts toward it.</p>
          {shape.linkTypes.map((l) => (
            <label key={l} className="check"><input type="checkbox" checked={cfg.linkTypes.includes(l)} onChange={() => set({ ...cfg, linkTypes: toggle(cfg.linkTypes, l) })} /> {l}</label>
          ))}
        </fieldset>
      </div>
    </div>
  );
}

/** The part of Settings that changes the choice for a project that is already set up. */
export function WhatCounts({ project, config }: { project: string; config: Config | null }) {
  const [cfg, setCfg] = useState<Config | null>(config);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const save = async () => {
    if (!cfg) return;
    setBusy(true); setNote(null);
    const r = await call<{ job: { id: string } }>('saveConfig', { config: cfg });
    setBusy(false);
    setNote(r.ok ? { kind: 'success', text: 'Saved. Headcount is reading your ideas again; press Recover on the Demand Map to count them.' } : { kind: 'error', text: r.message });
  };
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3>What counts</h3>
      <p className="muted" style={{ margin: '4px 0 12px' }}>Which issue types are ideas, which are requests, and which links tie them together.</p>
      <TypePicker project={project} onChange={(c) => setCfg(c)} />
      {note && <div className={`banner${note.kind === 'error' ? ' error' : ''}`} role={note.kind === 'error' ? 'alert' : 'status'} style={{ marginTop: 12 }}><div className="grow"><strong>{note.text}</strong></div></div>}
      <div className="actions" style={{ marginTop: 12 }}><button className="btn primary" onClick={save} disabled={busy || !cfg}>{busy ? 'Saving…' : 'Save and read the ideas again'}</button></div>
    </div>
  );
}
