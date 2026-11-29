import { afterEach, describe, expect, it, vi } from 'vitest';
import { planBatches } from '../../src/catalog/index';
import type { Check } from '../../src/shared/types';
import { runBatch, runHeaderChecks } from '../../src/engine/run';
import { startFixture, type Variant } from '../fixtures/site';
import { dohFake } from '../helpers/doh';
import { fixtureCtx } from '../helpers/scan';

const text = { es: 'x', en: 'x' };
const extraChecks: Check[] = [
  {
    id: 'test-hsts', name: text, section: 'security', stacks: ['*'], severity: 'medium', probe: { kind: 'header' },
    match: { failWhen: 'no-match', header: { name: 'strict-transport-security' } },
    title: text, why: text, fix: { generic: text },
  },
  {
    id: 'test-spf', name: text, section: 'security', stacks: ['*'], severity: 'low', probe: { kind: 'dns', record: 'SPF' },
    match: { failWhen: 'no-match' }, title: text, why: text, fix: { generic: text },
  },
  {
    id: 'test-git-head', name: text, section: 'security', stacks: ['*'], severity: 'high', probe: { kind: 'http', path: '/.git/HEAD' },
    match: { failWhen: 'match', bodyRegex: '^ref: ' }, title: text, why: text, fix: { generic: text },
  },
  {
    id: 'test-bad-regex', name: text, section: 'security', stacks: ['*'], severity: 'high', probe: { kind: 'http', path: '/.env' },
    match: { failWhen: 'match', bodyRegex: '(' }, title: text, why: text, fix: { generic: text },
  },
];

vi.mock('../../src/catalog/index', async importOriginal => {
  const original = await importOriginal<typeof import('../../src/catalog/index')>();
  return {
    ...original,
    getCheck: (id: string) => extraChecks.find(c => c.id === id) ?? original.getCheck(id),
    headerChecks: (...args: Parameters<typeof original.headerChecks>) => [
      ...original.headerChecks(...args),
      ...extraChecks.filter(c => c.probe.kind === 'header'),
    ],
  };
});

let close: (() => Promise<void>) | undefined;

afterEach(async () => {
  await close?.();
  close = undefined;
});

async function fixture(variant: Variant) {
  const site = await startFixture(variant);
  close = site.close;
  return fixtureCtx(site.origin);
}

describe('runBatch', () => {
  it('fails env-file against the vulnerable site', async () => {
    const ctx = await fixture('vulnerable');
    const [result] = await runBatch(['env-file'], ctx, fetch);
    expect(result.status).toBe('fail');
    expect(result.evidence).toBe('DB_PASSWORD=••••');
  });

  it('passes env-file against the safe site', async () => {
    const ctx = await fixture('safe');
    const [result] = await runBatch(['env-file'], ctx, fetch);
    expect(result.status).toBe('pass');
  });

  it('passes env-file against a catch-all site', async () => {
    const ctx = await fixture('catchall');
    const [result] = await runBatch(['env-file'], ctx, fetch);
    expect(result.status).toBe('pass');
  });

  it('reports env-file as blocked against a site that blocks everything', async () => {
    const ctx = await fixture('blocked');
    const [result] = await runBatch(['env-file'], ctx, fetch);
    expect(result).toEqual({ id: 'env-file', status: 'unknown', reason: 'blocked' });
  });

  it('returns unknown with reason ambiguous for an unknown id', async () => {
    const ctx = await fixture('safe');
    const results = await runBatch(['no-such-check'], ctx, fetch);
    expect(results).toEqual([{ id: 'no-such-check', status: 'unknown', reason: 'ambiguous' }]);
  });

  it('keeps the other results when one probe throws', async () => {
    const ctx = await fixture('vulnerable');
    const flaky = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (new URL(url).pathname === '/.git/HEAD') throw new Error('boom');
      return fetch(input, init);
    }) as typeof fetch;
    const results = await runBatch(['test-git-head', 'env-file'], ctx, flaky);
    expect(results).toEqual([
      { id: 'test-git-head', status: 'unknown', reason: 'ambiguous' },
      { id: 'env-file', status: 'fail', evidence: 'DB_PASSWORD=••••' },
    ]);
  });

  it('keeps the other results when evaluating one check throws', async () => {
    const ctx = await fixture('vulnerable');
    const results = await runBatch(['test-bad-regex', 'env-file'], ctx, fetch);
    expect(results).toEqual([
      { id: 'test-bad-regex', status: 'unknown', reason: 'ambiguous' },
      { id: 'env-file', status: 'fail', evidence: 'DB_PASSWORD=••••' },
    ]);
  });

  it('runs dns checks through DoH on the scanned host', async () => {
    const ctx = { origin: 'https://ejemplo.com', host: 'ejemplo.com', base: { status: 404, hash: '' }, homeStatus: 200 };
    const fetchFn = dohFake({}, { 'ejemplo.com': { TXT: ['"v=spf1 -all"'] } });
    const results = await runBatch(['test-spf'], ctx, fetchFn);
    expect(results).toEqual([{ id: 'test-spf', status: 'pass' }]);
  });

  it('keeps at most 6 requests in flight and the order of results', async () => {
    const ids = planBatches([], 'example.com').flat().slice(0, 30);
    let active = 0;
    let peak = 0;
    const slow = (async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active--;
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;
    const ctx = { origin: 'https://ejemplo.com', host: 'ejemplo.com', base: { status: 404, hash: '' }, homeStatus: 200 };
    const results = await runBatch(ids, ctx, slow);
    expect(peak).toBe(6);
    expect(results.map(r => r.id)).toEqual(ids);
  });

  it('keeps the order of ids', async () => {
    const ctx = await fixture('vulnerable');
    const ids = ['no-such-check', 'env-file', 'other-missing'];
    const results = await runBatch(ids, ctx, fetch);
    expect(results.map(r => r.id)).toEqual(ids);
  });
});

describe('runHeaderChecks', () => {
  const home = (headers: Record<string, string>) => ({ status: 200, headers: new Headers(headers), body: '', hash: '' });

  it('fails a header check when the home lacks the header', () => {
    const results = runHeaderChecks([], 'example.com', home({}));
    expect(results.find(r => r.id === 'test-hsts')).toEqual({ id: 'test-hsts', status: 'fail' });
  });

  it('passes a header check when the home sends the header', () => {
    const results = runHeaderChecks([], 'example.com', home({ 'strict-transport-security': 'max-age=31536000' }));
    expect(results.find(r => r.id === 'test-hsts')).toEqual({ id: 'test-hsts', status: 'pass' });
  });

  it('skips the page-only header checks when the home is not HTML', () => {
    const HTML_ONLY = ['csp', 'frame-ancestors', 'referrer-policy'];
    const api = runHeaderChecks([], 'example.com', { status: 200, headers: new Headers({ 'content-type': 'application/json' }), body: '{"ok":true}', hash: '' });
    expect(api.filter(r => HTML_ONLY.includes(r.id))).toEqual([]);
    expect(api.map(r => r.id)).toEqual(expect.arrayContaining(['hsts', 'x-content-type', 'cookie-flags']));
    for (const headers of [{ 'content-type': 'text/html; charset=utf-8' }, {}] as Record<string, string>[]) {
      const page = runHeaderChecks([], 'example.com', { status: 200, headers: new Headers(headers), body: '<!doctype html><html></html>', hash: '' });
      expect(page.map(r => r.id)).toEqual(expect.arrayContaining(HTML_ONLY));
    }
  });

  it('accepts a CSP set in a meta tag, but not for framing, which only the header can restrict', () => {
    const body = `<!doctype html><head><META http-equiv='Content-Security-Policy' content="default-src 'self'; frame-ancestors 'none'"></head>`;
    const results = runHeaderChecks([], 'example.com', { ...home({ 'content-type': 'text/html' }), body });
    expect(results.find(r => r.id === 'csp')).toEqual({ id: 'csp', status: 'pass' });
    expect(results.find(r => r.id === 'frame-ancestors')).toEqual({ id: 'frame-ancestors', status: 'fail' });
  });

  it('ignores meta tags for other headers and CSP text outside a meta tag', () => {
    const body = '<!doctype html><meta http-equiv="refresh" content="5"><p>http-equiv="Content-Security-Policy"</p>';
    const results = runHeaderChecks([], 'example.com', { ...home({ 'content-type': 'text/html' }), body });
    expect(results.find(r => r.id === 'csp')).toEqual({ id: 'csp', status: 'fail' });
  });

  it.each([301, 302, 404, 410])('reports every header check as ambiguous when the home answers %i', status => {
    const results = runHeaderChecks([], 'example.com', { ...home({ 'strict-transport-security': 'max-age=31536000' }), status });
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) expect(result).toEqual({ id: result.id, status: 'unknown', reason: 'ambiguous' });
  });

  it.each([401, 403, 429, 500, 502, 503, 504, 520])('reports every header check as blocked when the home answers %i', status => {
    const results = runHeaderChecks([], 'example.com', { ...home({ 'strict-transport-security': 'max-age=31536000' }), status });
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) expect(result).toEqual({ id: result.id, status: 'unknown', reason: 'blocked' });
  });
});
