import { useCallback, useEffect, useRef, useState } from 'react';
import { call, Card, Job, PublicAnswer, QueueSummary } from './api';
import { SOURCE } from './model';
import { CONFIDENCE_WORD, fitWidth, joinCards, queueKey } from './logic';
import evidence from './generated/evidence-ui.json';

const WORD = CONFIDENCE_WORD;

type Done = { second?: number; request: string; idea: string; people: number; before: number; undoId: string; answer: PublicAnswer | null; open: boolean };

export function Queue({ sample, ideaTitle }: { sample: boolean; ideaTitle: (key: string) => string }) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState(0);
  const [done, setDone] = useState<Done | null>(null);
  const [summary, setSummary] = useState<QueueSummary>({ decided: 0, matchedPublic: 0 });
  const [newIdea, setNewIdea] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const decided = useRef(new Set<string>());

  const refresh = useCallback(async () => {
    const r = await call<{ cards: Card[]; summary: QueueSummary; note: string | null }>('queueList');
    if (!r.ok) { setError(r.message); return null; }
    setNote(r.note);
    setCards(r.cards);
    setSummary(r.summary);
    return r.cards;
  }, []);

  const refreshSummary = useCallback(async () => {
    const r = await call<{ cards: Card[]; summary: QueueSummary }>('queueList');
    if (r.ok) setSummary(r.summary);
  }, []);

  /** Matches the requests that have no card yet. Cards join while it runs, and the card on screen never changes under a key press. */
  const join = useCallback(async () => {
    const l = await call<{ cards: Card[]; summary: QueueSummary; note: string | null }>('queueList');
    if (!l.ok) return;
    setNote(l.note);
    setSummary(l.summary);
    setCards((c) => joinCards(c ?? [], l.cards, decided.current));
  }, []);
  const build = useCallback(async () => {
    setBuilding(true); setError(null);
    const r = await call<{ job: Job }>('startQueue');
    if (!r.ok) { setError(r.message); setBuilding(false); return; }
    let job = r.job;
    for (let n = 1; n <= 240 && job.state !== 'done' && job.state !== 'failed'; n++) {
      await new Promise((res) => setTimeout(res, 1200));
      const s = await call<{ job: Job }>('jobStatus', { id: job.id });
      if (s.ok && s.job) job = s.job;
      if (n % 4 === 0) await join();
    }
    await join();
    if (job.state === 'failed') setError(job.error?.message ?? 'The queue could not be built. Press Retry.');
    else if (job.state !== 'done') setError('Matching is taking longer than usual. Press Retry to look again.');
    setBuilding(false);
  }, [join]);

  useEffect(() => { refresh().then((c) => { if (c) build(); }); }, []); // eslint-disable-line

  const card = cards && cards[0];
  useEffect(() => { setPick(0); setNewIdea(null); }, [card?.request]);

  const [undone, setUndone] = useState<null | { request: string; idea: string; from: number; to: number }>(null);
  const approve = useCallback(async () => {
    if (!card || busy) return;
    const target = card.proposals[pick];
    if (!target) return;
    setBusy(true);
    const r = await call<{ idea: string; people: number; peopleBefore: number; undoId: string; code?: string; answer: PublicAnswer | null }>('approve', { request: card.request, idea: target.key });
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    setError(null);
    setUndone(null);
    const at = r.answer && !r.answer.matched ? card.proposals.findIndex((p) => p.key === r.answer!.key) + 1 : 0;
    setDone({ second: at || undefined, request: card.request, idea: r.idea, people: r.people, before: r.peopleBefore, undoId: r.undoId, answer: r.answer, open: card.publicStatus === 'open' });
    decided.current.add(card.request);
    setCards((c) => (c ? c.slice(1) : c));
    void refreshSummary();
  }, [card, pick, busy]);

  const notMatch = useCallback(async () => {
    if (!card || busy) return;
    const target = card.proposals[pick];
    setBusy(true);
    const r = await call<{ card: Card }>('reject', { request: card.request, idea: target.key });
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    setCards((c) => (c ? [r.card, ...c.slice(1)] : c));
    setPick(0);
  }, [card, pick, busy]);

  const openNewIdea = useCallback(async () => {
    if (!card) return;
    const r = await call<{ title: string }>('draftTitle', { summary: card.title });
    setNewIdea(r.ok ? r.title : card.title);
    setTimeout(() => input.current?.focus(), 0);
  }, [card]);

  const createIdea = async () => {
    if (!card || !newIdea) return;
    setBusy(true);
    const r = await call<{ idea: string; people: number; answer: PublicAnswer | null }>('createIdea', { request: card.request, title: newIdea });
    setBusy(false);
    if (!r.ok) { setError(r.message); return; }
    setDone({ request: card.request, idea: r.idea, people: r.people, before: 0, undoId: '', answer: r.answer, open: card.publicStatus === 'open' });
    decided.current.add(card.request);
    setCards((c) => (c ? c.slice(1) : c));
    void refreshSummary();
  };

  const undo = async () => {
    if (!done?.undoId) return;
    const r = await call('undo', { undoId: done.undoId });
    if (!r.ok) { setError(r.message); return; }
    decided.current.delete(done.request);
    setUndone({ request: done.request, idea: done.idea, from: done.people, to: done.before });
    setDone(null);
    await refresh();
    void refreshSummary();
  };

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const k = queueKey({ key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, targetTag: t?.tagName }, card ? card.proposals.length : 0);
      if (k.do === 'approve') { e.preventDefault(); approve(); }
      else if (k.do === 'reject') { e.preventDefault(); notMatch(); }
      else if (k.do === 'new') { e.preventDefault(); openNewIdea(); }
      else if (k.do === 'pick') setPick(k.index!);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [approve, notMatch, openNewIdea, card]);

  const counts = (w: Card['confidence']) => (cards ?? []).filter((c) => c.confidence === w).length;

  if (cards === null || (building && !cards.length)) {
    return <div role="status"><h2>Morning queue</h2><p className="muted" style={{ margin: '8px 0 12px' }}>Matching open requests to your ideas. Nothing is linked until you approve it.</p><div className="skeleton" style={{ width: '70%', marginBottom: 8 }} /><div className="skeleton" style={{ width: '50%' }} /></div>;
  }

  return (
    <div className="queue">
      <div>
        <h2>Morning queue</h2>
        <p className="muted" style={{ margin: '4px 0 8px' }}>Each card is a request nobody has linked to an idea. Headcount proposes the idea; nothing is linked until you approve.</p>
        {sample && <p className="sample-tag" style={{ marginBottom: 12 }}><span className="lozenge info">Sample</span> Real requests from the public tracker, held back so you can match them yourself.</p>}
        {error && <div className="banner error" role="alert"><div className="grow"><strong>{error}</strong></div><button className="btn" onClick={() => { setError(null); build(); }}>Retry</button></div>}
        {note && <div className="banner" role="status"><div className="grow"><strong>{note}</strong>Matches are rough with so few ideas to choose from.</div></div>}
        {undone && !done && (
          <div className="banner" role="status"><div className="grow"><strong>Undone. {undone.request} is no longer linked to {undone.idea} and is back in the queue.</strong>People on that idea: <span className="num">{undone.from} → {undone.to}</span>.</div></div>
        )}
        {done && (
          <div className="banner success" role="status">
            <div className="grow"><strong>{done.request} counted toward {done.idea}.</strong>
              {done.before > 0 ? <>People on this idea: <span className="tick bump num">{done.before} → {done.people}</span>.</> : <>The new idea starts with <span className="tick bump num">{done.people}</span> {done.people === 1 ? 'person' : 'people'}.</>}
              {done.answer && <div className="answer"><span className={`lozenge ${done.answer.matched ? 'success' : 'warn'}`}>{done.answer.matched ? 'Same idea' : done.second ? `Suggestion ${done.second}` : 'Another idea'}</span> On the public tracker this request was closed into <a href={SOURCE + done.answer.source} target="_blank" rel="noreferrer">{done.answer.source}</a> {done.answer.title}. {done.answer.matched ? 'You chose the same one.' : done.second ? `That was suggestion ${done.second} on this card.` : 'It was not one of the three suggestions.'}</div>}
              {!done.answer && done.open && <div className="answer muted">This request is still open on the public tracker, so there is no public answer to compare with.</div>}</div>
            {done.undoId && <button className="btn" onClick={undo}>Undo</button>}
          </div>
        )}
        {card ? (
          <div className="card qcard" key={card.request}>
            <div className="qmeta">
              <span className={`lozenge ${WORD[card.confidence].cls}`}>{WORD[card.confidence].label}</span>
              {sample && <span className="lozenge info">Sample</span>}
              {sample && card.publicStatus && <span className="lozenge">{card.publicStatus === 'closed' ? 'Closed on the public tracker' : 'Open on the public tracker'}</span>}
              {sample || card.sourceUrl ? <a href={card.sourceUrl ?? SOURCE + card.request} target="_blank" rel="noreferrer">{card.request}</a> : <b>{card.request}</b>}
              <span>{card.votes} votes</span><span>{card.created.slice(0, 10)}</span>
            </div>
            <blockquote>{card.title}</blockquote>
            {card.noMatch ? (
              <div className="banner"><div className="grow"><strong>No idea in your list fits this request.</strong>Start a new idea from it, or pick the closest idea below.</div></div>
            ) : null}
            <div role="group" aria-label="Proposed ideas" style={{ display: 'grid', gap: 8 }}>
              {card.proposals.map((p, i) => (
                <button key={p.key} className="proposal" aria-pressed={pick === i} onClick={() => setPick(i)}>
                  <span className="n">{i + 1}</span>
                  <span>{sample ? <a href={SOURCE + p.key} onClick={(e) => e.stopPropagation()} target="_blank" rel="noreferrer">{p.key}</a> : <b>{p.key}</b>} {ideaTitle(p.key) || p.title}</span>
                  <span className="fit" role="img" aria-label={`Fit ${fitWidth(p.score, evidence.matcher.keywordWeight)} of 100`}><i style={{ width: `${fitWidth(p.score, evidence.matcher.keywordWeight)}%` }} /></span>
                </button>
              ))}
              <p className="muted" style={{ fontSize: 12 }}>The bar shows how well each idea fits, by meaning and by shared words.</p>
            </div>
            {newIdea !== null ? (
              <div className="field">
                <label htmlFor="newtitle">Title of the new idea</label>
                <input id="newtitle" ref={input} value={newIdea} onChange={(e) => setNewIdea(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') createIdea(); if (e.key === 'Escape') setNewIdea(null); }} />
                <div className="actions"><button className="btn primary" onClick={createIdea} disabled={busy || !newIdea.trim()}>Create idea and link</button><button className="btn" onClick={() => setNewIdea(null)}>Cancel</button></div>
              </div>
            ) : (
              <div className="actions">
                <button className="btn primary" onClick={approve} disabled={busy || !card.proposals.length}>Approve {card.proposals[pick] ? card.proposals[pick].key : ''}<kbd>A</kbd></button>
                <button className="btn" onClick={notMatch} disabled={busy}>Not a match<kbd>N</kbd></button>
                <button className="btn" onClick={openNewIdea} disabled={busy}>New idea<kbd>I</kbd></button>
                <span className="muted">Pick another idea with <span className="kbd">1</span> <span className="kbd">2</span> <span className="kbd">3</span></span>
              </div>
            )}
          </div>
        ) : (
          <div className="card"><h3>The queue is clear.</h3><p className="muted" style={{ margin: '4px 0 12px' }}>Every open request is linked to an idea or marked as not a match. New requests appear here the next time you look for them.</p><button className="btn primary" onClick={() => build()} disabled={building}>{building ? 'Looking…' : 'Look for new requests'}</button></div>
        )}
        {card && cards.length > 1 && (
          <section className="upnext" aria-label="Up next">
            <h3>Up next</h3>
            {cards.slice(1, 6).map((c) => (
              <button key={c.request} onClick={() => setCards((all) => (all ? [c, ...all.filter((x) => x.request !== c.request)] : all))} disabled={busy}>
                <span className={`lozenge ${WORD[c.confidence].cls}`}>{WORD[c.confidence].label}</span>
                <span className="t">{c.title}</span>
                <span className="t muted">{c.noMatch || !c.proposals[0] ? 'No idea fits yet' : ideaTitle(c.proposals[0].key) || c.proposals[0].title}</span>
              </button>
            ))}
            {cards.length > 6 && <p className="muted">and {cards.length - 6} more</p>}
          </section>
        )}
      </div>
      <aside className="side card" aria-label="Queue summary">
        <h3>{(cards ?? []).length} waiting</h3>
        <p className="muted" role="status" style={{ margin: building ? '4px 0 8px' : 0 }}>{building ? 'Looking for more requests. They join as they are matched.' : ''}</p>
        {(['very likely', 'likely', 'check', 'no match'] as const).map((w) => <div className="item" key={w}><span className={`lozenge ${WORD[w].cls}`}>{WORD[w].label}</span><span className="num">{counts(w)}</span></div>)}
        {sample && (
          <div className="summary" aria-live="polite">
            <h4>Against the public answer</h4>
            {summary.decided ? <p><b className="num">{summary.matchedPublic} of {summary.decided}</b> approvals matched the idea the public tracker closed the request into.</p> : <p className="muted">Approve a card to see whether your choice matches the idea the public tracker closed the request into.</p>}
          </div>
        )}
        <p className="muted" style={{ marginTop: 12 }}>Best matches come first. {sample ? `On this sample's ${evidence.selftest.every.n} closed requests, very likely was right ${evidence.selftest.every.byWord['very likely'].right} of ${evidence.selftest.every.byWord['very likely'].n} times, so a few cards will disagree with the public answer.` : 'The words come from measured accuracy.'} See How we know.</p>
      </aside>
    </div>
  );
}
