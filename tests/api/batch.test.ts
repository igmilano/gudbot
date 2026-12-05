import { describe, expect, it } from 'vitest';
import { handleBatch } from '../../src/api/batch';
import { planBatches } from '../../src/catalog/index';
import { signToken, type ScanClaims } from '../../src/engine/token';
import type { CheckResult, Env } from '../../src/shared/types';
import { TOKEN_TTL_S } from '../../src/shared/config';
import { memoryKv } from '../helpers/kv';
import { dohFake } from '../helpers/doh';
import { DOH_URL, fakeNet, memoryCache } from '../helpers/net';
import { memoryUsage } from '../helpers/usage';

const NOW = Date.parse('2026-11-21T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);
const IP = '203.0.113.7';
const SECRET = 'token-secret';

const claims: ScanClaims = {
  host: 'ejemplo.com', ip: IP, stacks: ['laravel', 'php'], server: 'nginx',
  base: { status: 404, hash: '00000000' }, homeStatus: 200, bot: 0, exp: NOW_S + TOKEN_TTL_S, paths: ['/'],
};

function setup(now = NOW) {
  const net = fakeNet({
    [DOH_URL]: dohFake({ TXT: ['v=spf1 -all'] }),
    'https://ejemplo.com/': () => new Response('not found', { status: 404 }),
  });
  const env: Env = { KV: memoryKv() as unknown as KVNamespace, TURNSTILE_SECRET: 'turnstile-secret', TOKEN_SECRET: SECRET };
  const cache = memoryCache();
  return { net, env, cache, deps: { fetch: net.fetch, now: () => now, cache } };
}

function batchRequest(body: unknown, ip = IP): Request {
  return new Request('https://gudbot.test/api/scan/batch', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify(body),
  });
}

describe('handleBatch', () => {
  it('runs the checks of the requested batch against the token host', async () => {
    const { env, deps, net } = setup();
    const token = await signToken(claims, SECRET);
    const res = await handleBatch(batchRequest({ token, index: 0 }), env, deps);
    expect(res.status).toBe(200);
    const { results } = (await res.json()) as { results: CheckResult[] };
    expect(results.map(r => r.id)).toEqual(planBatches(claims.stacks, claims.host)[0]);
    const siteCalls = net.calls.filter(u => !u.startsWith(`${DOH_URL}?`));
    expect(siteCalls.length).toBeGreaterThan(0);
    expect(siteCalls.every(u => u.startsWith('https://ejemplo.com/') || u.startsWith('http://ejemplo.com/'))).toBe(true);
  });

  it('logs the failed checks of the batch for the token host', async () => {
    const { env, deps } = setup();
    const net = fakeNet({
      [DOH_URL]: dohFake({ TXT: ['v=spf1 -all'] }),
      'https://ejemplo.com/.env': () => new Response('APP_NAME=demo\nDB_PASSWORD=hunter2\n', { status: 200 }),
      'https://ejemplo.com/': () => new Response('not found', { status: 404 }),
    });
    const usage = memoryUsage();
    const token = await signToken(claims, SECRET);
    const index = planBatches(claims.stacks, claims.host).findIndex(batch => batch.includes('env-file'));
    const res = await handleBatch(batchRequest({ token, index }), { ...env, USAGE: usage }, { ...deps, fetch: net.fetch });
    const { results } = (await res.json()) as { results: CheckResult[] };
    const failed = results.filter(r => r.status === 'fail').map(r => r.id);
    expect(usage.points.map(p => [p.blobs?.[0], p.blobs?.[1], p.blobs?.[3]])).toEqual(failed.map(id => ['fail', 'ejemplo.com', id]));
    expect(failed.length).toBeGreaterThan(0);
  });

  it('records the batch in the cache with the token lifetime', async () => {
    const { env, deps, cache } = setup();
    const token = await signToken(claims, SECRET);
    await handleBatch(batchRequest({ token, index: 0 }), env, deps);
    const [key] = [...cache.store.keys()];
    expect(key).toBe(`https://replay.invalid/${token.split('.')[1]}/0`);
    expect(cache.store.get(key)?.headers.get('cache-control')).toBe(`max-age=${TOKEN_TTL_S}`);
  });

  it('rejects the same batch twice with 409 replay', async () => {
    const { env, deps, net } = setup();
    const token = await signToken(claims, SECRET);
    expect((await handleBatch(batchRequest({ token, index: 0 }), env, deps)).status).toBe(200);
    const callsAfterFirst = net.calls.length;
    const res = await handleBatch(batchRequest({ token, index: 0 }), env, deps);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'replay' });
    expect(net.calls.length).toBe(callsAfterFirst);
  });

  it('rejects an expired token with 401 expired', async () => {
    const { env, deps } = setup(NOW + (TOKEN_TTL_S + 1) * 1000);
    const token = await signToken(claims, SECRET);
    const res = await handleBatch(batchRequest({ token, index: 0 }), env, deps);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'expired' });
  });

  it('rejects a token used from another IP with 401 ip', async () => {
    const { env, deps } = setup();
    const token = await signToken(claims, SECRET);
    const res = await handleBatch(batchRequest({ token, index: 0 }, '198.51.100.9'), env, deps);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'ip' });
  });

  it('rejects a missing or forged token with 401 token', async () => {
    const { env, deps } = setup();
    const forged = await signToken(claims, 'other-secret');
    for (const body of [{ index: 0 }, { token: forged, index: 0 }]) {
      const res = await handleBatch(batchRequest(body), env, deps);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'token' });
    }
  });

  it('rejects an index outside the batch plan with 400 index', async () => {
    const { env, deps, net } = setup();
    const token = await signToken(claims, SECRET);
    const count = planBatches(claims.stacks, claims.host).length;
    for (const index of [count, -1, 0.5, '0', null]) {
      const res = await handleBatch(batchRequest({ token, index }), env, deps);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'index' });
    }
    expect(net.calls).toEqual([]);
  });

  it('never answers 500 when the replay cache fails', async () => {
    const { env, deps } = setup();
    deps.cache.match = () => Promise.reject(new Error('cache down'));
    const token = await signToken(claims, SECRET);
    const res = await handleBatch(batchRequest({ token, index: 0 }), env, deps);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'unreachable' });
  });
});
