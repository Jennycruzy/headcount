// Stands in for @forge/bridge in the dev harness.
import { invoke as run } from './mock-engine';

export const invoke = run;
export const view = {
  theme: { enable: async () => {} },
  submit: async () => {},
  getContext: async () => {
    const screen = new URLSearchParams(location.search).get('screen');
    if (screen === 'admin') return { extension: { type: 'jira:adminPage' } };
    if (screen === 'macro') return { extension: { type: 'macro', config: { project: 'DEMO', count: '8' } } };
    if (screen === 'macro-config') return { extension: { type: 'macro', isConfiguring: true, config: { project: 'DEMO', count: '8' } } };
    const issue = new URLSearchParams(location.search).get('panel');
    return issue ? { extension: { type: 'jira:issuePanel', issue: { key: issue }, project: { key: 'DEMO' } } } : { extension: { type: 'jira:projectPage', project: { key: 'DEMO' } } };
  },
};
