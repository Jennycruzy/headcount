// Stands in for @forge/bridge in the dev harness.
import { invoke as run } from './mock-engine';

export const invoke = run;
export const view = {
  theme: { enable: async () => {} },
  getContext: async () => {
    const issue = new URLSearchParams(location.search).get('panel');
    return issue ? { extension: { type: 'jira:issuePanel', issue: { key: issue }, project: { key: 'DEMO' } } } : { extension: { type: 'jira:projectPage', project: { key: 'DEMO' } } };
  },
};
