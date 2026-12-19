import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const yaml = require('yaml');

const text = fs.readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
const manifest = yaml.parse(text);

describe('manifest', () => {
  it('declares the project page with the resolver', () => {
    expect(manifest.modules['jira:projectPage'][0]).toMatchObject({ title: 'Headcount', resource: 'main', resolver: { function: 'resolver-fn' } });
  });
  it('declares the evidence drawer as an issue panel on the same interface and resolver', () => {
    expect(manifest.modules['jira:issuePanel'][0]).toMatchObject({ title: 'Headcount', resource: 'main', resolver: { function: 'resolver-fn' } });
    expect(manifest.modules['jira:issuePanel'][0].icon).toMatch(/^https:\/\//);
  });
  it('declares the queue consumer in plain function form', () => {
    expect(manifest.modules.consumer).toEqual([{ key: 'index-consumer', queue: 'headcount-index', function: 'consumer-fn' }]);
  });
  it('points every function at the one handler file, so the model is bundled once', () => {
    const fns = manifest.modules.function;
    expect(fns.length).toBeGreaterThanOrEqual(2);
    for (const f of fns) expect(f.handler).toMatch(/^index\.[a-zA-Z]+$/);
    expect(manifest.modules.function.find((f) => f.key === 'consumer-fn').timeoutSeconds).toBe(300);
  });
  it('exports every handler the manifest names from src/index.js', () => {
    const exported = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
    for (const f of manifest.modules.function) expect(exported).toContain(`exports.${f.handler.split('.')[1]} =`);
    expect(fs.existsSync(new URL('../src/queue.js', import.meta.url))).toBe(false);
  });
  it('has no web trigger and no outside calls, so it stays eligible for Runs on Atlassian', () => {
    expect(manifest.modules.webtrigger).toBeUndefined();
    expect(manifest.permissions.external).toBeUndefined();
    expect(text).not.toMatch(/egress|webtrigger|remote:/);
  });
  it('asks for the permissions it uses and no more', () => {
    expect([...manifest.permissions.scopes].sort()).toEqual([
      'delete:object:jira', 'read:graph:conversation:external', 'read:graph:issue:jira', 'read:graph:message:external', 'read:jira-work',
      'read:object:jira', 'read:space:confluence', 'report:personal-data', 'storage:app', 'write:jira-work', 'write:object:jira', 'write:page:confluence',
    ]);
  });
  it('declares the Teamwork Graph connector with the object types that worked on a real site', () => {
    const c = manifest.modules['graph:connector'][0];
    expect(c).toMatchObject({ key: 'headcount-demand', capabilities: { replicatesPermissions: false, syncFidelity: 'upsert' }, datasource: { onConnectionChange: { function: 'on-connection-change-fn' } } });
    expect(c.objectTypes).toEqual(['atlassian:message', 'atlassian:conversation']);
  });
  it('runs the weekly page on a schedule, in the one handler file', () => {
    expect(manifest.modules.scheduledTrigger).toContainEqual({ key: 'weekly-demand', function: 'weekly-fn', interval: 'week' });
    expect(manifest.modules.function.find((f) => f.key === 'weekly-fn').handler).toBe('index.weekly');
  });
  it('reports stored account ids once a week, the longest Atlassian allows between reports', () => {
    expect(manifest.modules.scheduledTrigger).toContainEqual({ key: 'report-personal-data', function: 'report-personal-data-fn', interval: 'week' });
    expect(manifest.modules.scheduledTrigger).toHaveLength(2);
  });
  it('declares the comment trigger on the one handler file', () => {
    expect(manifest.modules.trigger).toEqual([{ key: 'headcount-comment', function: 'on-comment-fn', events: ['avi:jira:commented:issue'] }]);
    expect(manifest.modules.function.find((f) => f.key === 'on-comment-fn').handler).toBe('index.onComment');
  });
  it('gives the app 1024 MB on Node 22', () => {
    expect(manifest.app.runtime).toEqual({ name: 'nodejs22.x', memoryMB: 1024 });
  });
  it('carries the registered app id', () => {
    expect(manifest.app.id).toMatch(/^ari:cloud:ecosystem::app\/[0-9a-f-]{36}$/);
  });
  it('points the page at the built interface', () => {
    expect(manifest.resources).toEqual([{ key: 'main', path: 'static/headcount-ui/build' }]);
  });
});
