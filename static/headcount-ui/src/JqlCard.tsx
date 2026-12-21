import { useState } from 'react';

/** The JQL that sorts any backlog by people asking, with a copy button. */
export function JqlCard({ jql }: { jql: string }) {
  const [copied, setCopied] = useState<null | 'yes' | 'no'>(null);
  const copy = async () => {
    try { await navigator.clipboard.writeText(jql); setCopied('yes'); } catch { setCopied('no'); }
  };
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h3>Search by demand</h3>
      <p className="muted" style={{ margin: '4px 0 12px' }}>Recover writes each idea's count where Jira can search it. Paste this into the Jira issue search, in JQL mode, to sort a backlog by the people asking. Change the number to set the floor.</p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <code aria-label="JQL" style={{ padding: '6px 8px', background: 'var(--ds-background-neutral, #091e4208)', borderRadius: 3 }}>{jql}</code>
        <button className="btn" onClick={copy}>Copy</button>
        <span role="status" className="muted">{copied === 'yes' ? 'Copied.' : copied === 'no' ? 'Select the text and copy it by hand.' : ''}</span>
      </div>
      <p className="muted" style={{ marginTop: 8 }}>The field People asking shows the same number: add it as a column in a list, or to the work type's screen to see it on each idea.</p>
    </div>
  );
}
