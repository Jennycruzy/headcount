// Stands in for @forge/bridge in the dev harness.
import { invoke as run } from './mock-engine';

export const invoke = run;
// ?rovo=off answers as a site without Rovo, ?rovo=fail as one where the chat does not open.
const rovoMode = () => new URLSearchParams(location.search).get('rovo');
export const rovo = {
  isEnabled: async () => { await new Promise((r) => setTimeout(r, 400)); return rovoMode() !== 'off'; },
  open: async () => { if (rovoMode() === 'fail') throw new Error('unsupported'); },
};
export const router = { open: async (url: string) => { (window as unknown as { opened?: string }).opened = url; } };
export const view = {
  theme: { enable: async () => {} },
  submit: async (payload: unknown) => { (window as unknown as { submitted?: unknown }).submitted = payload; },
  getContext: async () => {
    const screen = new URLSearchParams(location.search).get('screen');
    if (screen === 'admin') return { extension: { type: 'jira:adminPage' } };
    if (screen === 'macro') return { extension: { type: 'macro', config: { project: 'DEMO', count: '8' } } };
    if (screen === 'macro-config') return { extension: { type: 'macro', macro: { isConfiguring: true, isInserting: true }, config: new URLSearchParams(location.search).has('many') ? null : { project: 'DEMO', count: '8' } } };
    const issue = new URLSearchParams(location.search).get('panel');
    return issue ? { extension: { type: 'jira:issueContext', issue: { key: issue }, project: { key: 'DEMO' } } } : { extension: { type: 'jira:projectPage', project: { key: 'DEMO' } } };
  },
};
