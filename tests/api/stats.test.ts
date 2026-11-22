import { describe, expect, it } from 'vitest';
import { handleStats } from '../../src/api/stats';
import type { Env } from '../../src/shared/types';
import { memoryKv } from '../helpers/kv';
import { fakeNet, memoryCache } from '../helpers/net';

const NOW = Date.parse('2026-11-21T12:00:00Z');

function setup() {
  const kv = memoryKv();
  const env: Env = { KV: kv as unknown as KVNamespace, TURNSTILE_SECRET: 'turnstile-secret', TOKEN_SECRET: 'token-secret' };
  return { kv, env, deps: { fetch: fakeNet({}).fetch, now: () => NOW, cache: memoryCache() } };
}

const statsRequest = () => new Request('https://gudbot.test/api/stats');

describe('handleStats', () => {
  it('returns the stats with a short cache', async () => {
    const { env, deps, kv } = setup();
    kv.store.set('stats', JSON.stringify({ day: '2026-11-21', used: 4, total: 40 }));
    const res = await handleStats(statsRequest(), env, deps);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('max-age=30');
    expect(await res.json()).toMatchObject({ day: '2026-11-21', used: 4, total: 40, limit: 300 });
  });

  it('answers 503 when KV fails', async () => {
    const { env, deps } = setup();
    env.KV = { get: () => Promise.reject(new Error('kv down')) } as unknown as KVNamespace;
    const res = await handleStats(statsRequest(), env, deps);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'unavailable' });
  });
});
