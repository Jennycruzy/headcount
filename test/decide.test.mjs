import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const yaml = require('yaml');
const { NO_SPACE } = require('../src/engine/weekly.js');
const { AGENT, SENT, askRovo, rovoQuestion, writePage, pagePath, countsState, whyRecover } = await import('../static/headcount-ui/src/decide.ts');

describe('asking Rovo from the card', () => {
  const q = rovoQuestion('DEMO', 'DEMO-17');
  const bridge = (over = {}) => ({ isEnabled: vi.fn(async () => true), open: vi.fn(async () => {}), ...over });
  it('names the project and the idea in the question', () => {
    expect(q).toContain('In project DEMO');
    expect(q).toContain('DEMO-17');
  });
  it('opens the agent the manifest declares, with the question', async () => {
    const agent = yaml.parse(fs.readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8')).modules['rovo:agent'][0];
    expect(AGENT).toEqual({ key: agent.key, name: agent.name });
    const b = bridge();
    expect(await askRovo(b, q)).toEqual({ state: 'sent', why: SENT });
    expect(b.open).toHaveBeenCalledWith({ type: 'forge', agentKey: agent.key, agentName: agent.name, prompt: q });
  });
  it('never claims the chat is open, and says how to ask when no chat appears', () => {
    expect(SENT).not.toMatch(/chat is open|opened/i);
    expect(SENT).toMatch(/Headcount agent answers on the right.*ask it yourself.*Ask Rovo at the top of Jira.*pick Headcount/);
    const card = fs.readFileSync(new URL('../static/headcount-ui/src/Decide.tsx', import.meta.url), 'utf8');
    expect(card).not.toContain('Rovo chat is open');
    expect(card).toContain('{asked && (');
  });
  it('shows the question to copy when Rovo is off, without trying to open it', async () => {
    const b = bridge({ isEnabled: async () => false });
    expect(await askRovo(b, q)).toMatchObject({ state: 'copy', why: expect.stringContaining('Rovo is off') });
    expect(b.open).not.toHaveBeenCalled();
  });
  it.each([
    ['refuses to open', { open: async () => { throw new Error('unsupported'); } }],
    ['cannot say if Rovo is on', { isEnabled: async () => { throw new Error('old host'); } }],
    ['never answers', { open: () => new Promise(() => {}) }],
  ])('shows the question to copy when the host %s', async (_, over) => {
    expect(await askRovo(bridge(over), q, 20)).toMatchObject({ state: 'copy', why: expect.stringContaining('did not open') });
  });
});

describe('writing the page from the card', () => {
  it('says the page was written and keeps its id for the link', async () => {
    expect(await writePage(async () => ({ ok: true, title: 'Demand this week', pageId: '9' }))).toEqual({ state: 'written', text: 'Wrote the page: Demand this week.', pageId: '9' });
  });
  it('says when this week already has one', async () => {
    expect((await writePage(async () => ({ ok: true, already: true, title: 'T', pageId: '9' }))).text).toContain('already there');
  });
  it('says when the page was brought up to date, was already there, or was left because a person edited it', async () => {
    const said = async (r) => (await writePage(async () => ({ ok: true, title: 'T', pageId: '9', ...r }))).text;
    expect(await said({ updated: true })).toBe("Brought this week's page up to date: T.");
    expect(await said({ already: true })).toBe("This week's page is already there: T.");
    expect(await said({ already: true, edited: true })).toContain('Headcount left it as it is');
  });
  it('sends the person to Settings on the answer the engine gives when no space is set', async () => {
    expect(await writePage(async () => NO_SPACE)).toEqual({ state: 'no-space' });
  });
  it('passes on the sentence of any other failure, and has its own when nothing answers', async () => {
    expect(await writePage(async () => ({ ok: false, code: 'unknown-space', message: 'No such space.' }))).toEqual({ state: 'failed', text: 'No such space.' });
    expect(await writePage(async () => { throw new Error('network'); })).toMatchObject({ state: 'failed', text: expect.stringContaining('was not written') });
  });
  it('links to the page on the same site', () => { expect(pagePath('12 3')).toBe('/wiki/pages/viewpage.action?pageId=12%203'); });
});

describe('when the page and Rovo have counts to read', () => {
  it.each([
    [null, true, 'ready'], [null, false, 'writing'], [{ state: 'queued' }, false, 'writing'], [{ state: 'running' }, true, 'writing'],
    [{ state: 'done' }, false, 'ready'], [{ state: 'failed' }, true, 'failed'],
  ])('job %j, counted before %s: %s', (job, counted, out) => { expect(countsState(job, counted)).toBe(out); });
});

describe('the line beside Recover', () => {
  it('gives the number it is handed', () => {
    expect(whyRecover(1234)).toMatch(/^1,234 closed requests are not counted yet/);
    expect(whyRecover(1)).toMatch(/^1 closed request is not/);
    expect(whyRecover(0)).toBe('');
  });
});
