import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const manifest = fs.readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');

describe('manifest', () => {
  it('declares the project page with the resolver', () => {
    expect(manifest).toMatch(/jira:projectPage:/);
    expect(manifest).toMatch(/title: Headcount/);
    expect(manifest).toMatch(/resolver:\s+function: resolver-fn/);
  });
  it('declares the queue consumer in plain function form', () => {
    expect(manifest).toMatch(/consumer:\s+- key: index-consumer\s+queue: headcount-index\s+function: consumer-fn/);
    expect(manifest).not.toMatch(/consumer:[\s\S]*?resolver:\s+method/);
  });
  it('gives the app 1024 MB on Node 22', () => {
    expect(manifest).toMatch(/name: nodejs22\.x/);
    expect(manifest).toMatch(/memoryMB: 1024/);
  });
  it('leaves the app id as a placeholder to be filled at registration', () => {
    expect(manifest).toMatch(/id: ari:cloud:ecosystem::app\/REPLACE-WITH-APP-ID/);
  });
  it('points the page at the built interface', () => {
    expect(manifest).toMatch(/path: static\/headcount-ui\/build/);
  });
});
