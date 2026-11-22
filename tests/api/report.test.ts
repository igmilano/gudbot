import { describe, expect, it } from 'vitest';
import { handleReadReport, handleShareReport, newReportId } from '../../src/api/report';
import { signToken, type ScanClaims } from '../../src/engine/token';
import { REPORT_TTL_S, SHARE_WINDOW_S, TOKEN_TTL_S } from '../../src/shared/config';
import { REPORT_ID, REPORT_PREFIX } from '../../src/shared/keys';
import type { Env, StoredReport } from '../../src/shared/types';
import { memoryKv } from '../helpers/kv';
import { fakeNet, memoryCache } from '../helpers/net';

const NOW = Date.parse('2026-11-21T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);
const IP = '203.0.113.7';
const SECRET = 'token-secret';

const claims: ScanClaims = {
  host: 'ejemplo.com', ip: IP, stacks: ['laravel', 'php'], server: 'nginx',
  base: { status: 404, hash: '00000000' }, homeStatus: 200, bot: 88, exp: NOW_S + TOKEN_TTL_S, paths: ['/'],
};
const RESULTS = [{ id: 'env-file', status: 'fail' }, { id: 'ai-robots', status: 'info', evidence: 'no_rules' }];

function setup(now = NOW) {
  const kv = memoryKv();
  const env: Env = { KV: kv as unknown as KVNamespace, TURNSTILE_SECRET: 'turnstile-secret', TOKEN_SECRET: SECRET };
  const cache = memoryCache();
  return { kv, env, cache, deps: { fetch: fakeNet({}).fetch, now: () => now, cache } };
}

function shareRequest(body: unknown, ip = IP): Request {
  return new Request('https://gudbot.test/api/report', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const readRequest = (id: string) => new Request(`https://gudbot.test/api/report/${id}`);

describe('newReportId', () => {
  it('is 22 base64url characters from 128 random bits', () => {
    const ids = new Set(Array.from({ length: 200 }, newReportId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(REPORT_ID);
  });
});

describe('handleShareReport', () => {
  it('stores the report for 30 days under a random id', async () => {
    const { env, deps, kv } = setup();
    const token = await signToken(claims, SECRET);
    const res = await handleShareReport(shareRequest({ token, results: RESULTS, skippedBundles: 1 }), env, deps);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const { id } = (await res.json()) as { id: string };
    expect(id).toMatch(REPORT_ID);
    expect(kv.writes).toBe(1);
    expect(kv.ttls.get(REPORT_PREFIX + id)).toBe(REPORT_TTL_S);
    expect(REPORT_TTL_S).toBe(30 * 86400);
    const stored: StoredReport = JSON.parse(kv.store.get(REPORT_PREFIX + id)!);
    expect(stored).toEqual({
      host: 'ejemplo.com', stacks: ['laravel', 'php'], server: 'nginx', bot: 88, results: RESULTS, skippedBundles: 1,
      createdAt: '2026-11-21T12:00:00.000Z',
    });
  });

  it('takes host, stacks, server and bot from the token, not from the body', async () => {
    const { env, deps, kv } = setup();
    const token = await signToken(claims, SECRET);
    const body = { token, results: RESULTS, skippedBundles: 0, host: 'evil.example', stacks: ['wordpress'], server: 'caddy', bot: 1 };
    const res = await handleShareReport(shareRequest(body), env, deps);
    const { id } = (await res.json()) as { id: string };
    expect(JSON.parse(kv.store.get(REPORT_PREFIX + id)!)).toMatchObject({ host: 'ejemplo.com', stacks: ['laravel', 'php'], server: 'nginx', bot: 88 });
  });

  it('answers a repeated share of the same scan with the same id and no new write', async () => {
    const { env, deps, kv } = setup();
    const token = await signToken(claims, SECRET);
    const first = (await (await handleShareReport(shareRequest({ token, results: RESULTS, skippedBundles: 0 }), env, deps)).json()) as { id: string };
    const again = await handleShareReport(shareRequest({ token, results: [], skippedBundles: 0 }), env, deps);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ id: first.id });
    expect(kv.writes).toBe(1);
  });

  it('accepts a token past its expiry within the share window', async () => {
    const { env, deps } = setup(NOW + (TOKEN_TTL_S + SHARE_WINDOW_S) * 1000);
    const token = await signToken(claims, SECRET);
    const res = await handleShareReport(shareRequest({ token, results: RESULTS, skippedBundles: 0 }), env, deps);
    expect(res.status).toBe(200);
  });

  it('rejects a token past the share window', async () => {
    const { env, deps, kv } = setup(NOW + (TOKEN_TTL_S + SHARE_WINDOW_S + 1) * 1000);
    const token = await signToken(claims, SECRET);
    const res = await handleShareReport(shareRequest({ token, results: RESULTS, skippedBundles: 0 }), env, deps);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'expired' });
    expect(kv.writes).toBe(0);
  });

  it('rejects a token from another IP, a forged token and a missing one', async () => {
    const { env, deps, kv } = setup();
    const token = await signToken(claims, SECRET);
    const other = await handleShareReport(shareRequest({ token, results: RESULTS, skippedBundles: 0 }, '198.51.100.1'), env, deps);
    expect(await other.json()).toEqual({ error: 'ip' });
    const forged = await signToken(claims, 'other-secret');
    const bad = await handleShareReport(shareRequest({ token: forged, results: RESULTS, skippedBundles: 0 }), env, deps);
    expect(bad.status).toBe(401);
    expect(await bad.json()).toEqual({ error: 'token' });
    const missing = await handleShareReport(shareRequest({ results: RESULTS, skippedBundles: 0 }), env, deps);
    expect(missing.status).toBe(401);
    expect(kv.writes).toBe(0);
  });

  it('rejects results with text from outside the catalog', async () => {
    const { env, deps, kv } = setup();
    const token = await signToken(claims, SECRET);
    const results = [{ id: 'env-file', status: 'fail', evidence: 'Buy cheap things at spam.example' }];
    const res = await handleShareReport(shareRequest({ token, results, skippedBundles: 0 }), env, deps);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'report' });
    expect(kv.writes).toBe(0);
  });

  it('rejects a body over the size cap', async () => {
    const { env, deps, kv } = setup();
    const token = await signToken(claims, SECRET);
    const res = await handleShareReport(shareRequest({ token, results: RESULTS, skippedBundles: 0, pad: 'x'.repeat(20000) }), env, deps);
    expect(res.status).toBe(401);
    expect(kv.writes).toBe(0);
  });

  it('answers 503 when KV refuses the write', async () => {
    const { env, deps, kv, cache } = setup();
    kv.failPuts = true;
    const token = await signToken(claims, SECRET);
    const res = await handleShareReport(shareRequest({ token, results: RESULTS, skippedBundles: 0 }), env, deps);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'unavailable' });
    expect(cache.store.size).toBe(0);
  });
});

describe('handleReadReport', () => {
  it('returns the stored report, private and not indexed', async () => {
    const { env, kv } = setup();
    const stored = JSON.stringify({ host: 'ejemplo.com', results: RESULTS });
    kv.store.set(`${REPORT_PREFIX}AAAAAAAAAAAAAAAAAAAAAA`, stored);
    const res = await handleReadReport(readRequest('AAAAAAAAAAAAAAAAAAAAAA'), env);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.text()).toBe(stored);
  });

  it('answers 404 for an unknown or malformed id', async () => {
    const { env } = setup();
    for (const id of ['AAAAAAAAAAAAAAAAAAAAAA', 'short', 'AAAAAAAAAAAAAAAAAAAAA%2F', 'AAAAAAAAAAAAAAAAAAAAAAA']) {
      const res = await handleReadReport(readRequest(id), env);
      expect(res.status, id).toBe(404);
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(await res.json()).toEqual({ error: 'not_found' });
    }
  });

  it('answers 503 when KV fails', async () => {
    const { env } = setup();
    env.KV = { get: () => Promise.reject(new Error('kv down')) } as unknown as KVNamespace;
    const res = await handleReadReport(readRequest('AAAAAAAAAAAAAAAAAAAAAA'), env);
    expect(res.status).toBe(503);
  });
});
