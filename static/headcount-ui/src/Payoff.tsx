import { useEffect, useState } from 'react';
import { SOURCE, plural, whyItGrew } from './model';
import type { Ranked } from './model';

const COUNT_MS = 900;

type Props = { lead: Ranked; isNew: boolean; sample: boolean; reduced: boolean; animate: boolean; onWhoAsked: () => void; onShare: () => void; onClose: () => void };

/** The result of Recover, on the map itself: the idea that moved, how many people it really has, and where they were. */
export function Payoff({ lead, isNew, sample, reduced, animate, onWhoAsked, onShare, onClose }: Props) {
  const { idea, rank, was } = lead;
  const why = whyItGrew(idea);
  const still = reduced || !animate;
  const [n, setN] = useState(still ? idea.people : idea.own);
  useEffect(() => {
    if (still) { setN(idea.people); return; }
    const t0 = performance.now(); let id = 0;
    const step = (t: number) => {
      const f = Math.max(0, Math.min(1, (t - t0) / COUNT_MS));
      setN(Math.round(idea.own + (idea.people - idea.own) * (1 - (1 - f) ** 3)));
      if (f < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [idea.k, still]); // eslint-disable-line

  return (
    <section className={`payoff${still ? '' : ' enter'}`} aria-label="What Recover found">
      <button className="x" onClick={onClose} aria-label="Hide this and show the whole map">×</button>
      <p className="kick">{isNew ? 'New in your top 10' : 'Biggest move'}</p>
      <h3>{idea.t}</h3>
      <div className="big num" aria-label={`${idea.own} people before, ${idea.people} people now. From number ${was} to number ${rank}.`}>
        <span className="from">{idea.own}</span><span className="to-arrow" aria-hidden="true">→</span><b>{n}</b><span className="unit">people</span>
        <span className="place">#{was} → <b>#{rank}</b></span>
      </div>
      <p className="why-grew">
        {plural(why.found, 'more person was', 'more people were')} on {plural(why.closed, 'closed request', 'closed requests')}.
        {why.biggest && <> One, filed in {why.biggest.year}, still holds {plural(why.biggest.votes, 'vote', 'votes')}: {sample
          ? <a href={SOURCE + why.biggest.key} target="_blank" rel="noreferrer">{why.biggest.title}</a> : why.biggest.title}.</>}
      </p>
      <div className="do">
        <button className="dark-btn lamp" onClick={onWhoAsked}>See who asked</button>
        <button className="dark-btn" onClick={onShare}>Share it with the team</button>
      </div>
    </section>
  );
}
