import { EvidenceBody, useEvidence } from './Evidence';
import { call } from './api';

/** The evidence drawer on the idea's own Jira page: who is behind this idea, read with the viewer's own permissions. */
export function Panel({ issueKey }: { issueKey: string }) {
  const { ev, state, message, retry } = useEvidence(issueKey, null);
  return (
    <div className="panel">
      {state === 'loading' && !ev && <div className="skeleton" style={{ width: '60%' }} />}
      {state === 'error' && <div className="banner error"><div className="grow"><strong>{message}</strong></div><button className="btn" onClick={retry}>Retry</button></div>}
      {ev && <EvidenceBody ev={ev} sample={false} shown={8} onUndo={async (id) => { await call('undo', { undoId: id }); retry(); }} />}
    </div>
  );
}
