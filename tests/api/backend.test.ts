import { describe, expect, it } from 'vitest';
import { handleBackend } from '../../src/api/backend';
import { signToken, type ScanClaims } from '../../src/engine/token';
import { TOKEN_TTL_S } from '../../src/shared/config';
import type { Env } from '../../src/shared/types';
import { memoryKv } from '../helpers/kv';
import { fakeNet, memoryCache } from '../helpers/net';

const NOW = Date.parse('2026-11-21T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);
const IP = '203.0.113.7';
const SECRET = 'token-secret';
const SUPABASE = 'https://abcdefghijklmnopqrst.supabase.co';
const KEY = 'sb_publishable_abcdefghijklmnop';

const claims: ScanClaims = {
  host: 'ejemplo.com', ip: IP, stacks: ['vite'], server: 'nginx',
  base: { status: 404, hash: '00000000' }, homeStatus: 200, bot: 0, exp: NOW_S + TOKEN_TTL_S, paths: ['/'],
};

const backends = { supabase: { url: SUPABASE, key: KEY, tables: ['profiles'] } };

function setup() {
  const net = fakeNet({
    [`${SUPABASE}/rest/v1/`]: () => new Response(null, { status: 200, headers: { 'content-range': '0-0/12' } }),
    [`${SUPABASE}/storage/v1/bucket`]: () => Response.json([]),
    [`${SUPABASE}/auth/v1/settings`]: () => Response.json({ disable_signup: true }),
  });
  const env: Env = { KV: memoryKv() as unknown as KVNamespace, TURNSTILE_SECRET: 'turnstile-secret', TOKEN_SECRET: SECRET };
  return { net, env, deps: { fetch: net.fetch, now: () => NOW, cache: memoryCache() } };
}

function backendRequest(body: unknown, ip = IP): Request {
  return new Request('https://gudbot.test/api/scan/backend', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify(body),
  });
}

describe('handleBackend', () => {
  it('probes the validated backends and returns the results', async () => {
    const { env, deps, net } = setup();
    const token = await signToken(claims, SECRET);
    const res = await handleBackend(backendRequest({ token, backends }), env, deps);
    expect(res.status).toBe(200);
    const { results } = await res.json() as { results: unknown[] };
    expect(results).toEqual(expect.arrayContaining([
      { id: 'supabase-table-readable', status: 'fail', subject: 'profiles', evidence: '~12' },
      { id: 'supabase-bucket-list', status: 'pass' },
      { id: 'supabase-signup-open', status: 'pass' },
    ]));
    expect(net.calls).toHaveLength(3);
  });

  it('rejects an invalid token with 401 and fetches nothing', async () => {
    const { env, deps, net } = setup();
    const forged = await signToken(claims, 'other-secret');
    for (const body of [{ backends }, { token: forged, backends }, { token: 'garbage', backends }]) {
      const res = await handleBackend(backendRequest(body), env, deps);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'token' });
    }
    expect(net.calls).toEqual([]);
  });

  it('rejects a token used from another IP with 401 ip', async () => {
    const { env, deps } = setup();
    const token = await signToken(claims, SECRET);
    const res = await handleBackend(backendRequest({ token, backends }, '198.51.100.9'), env, deps);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'ip' });
  });

  it('rejects invalid backends with 400 and fetches nothing', async () => {
    const { env, deps, net } = setup();
    const token = await signToken(claims, SECRET);
    for (const bad of [
      undefined,
      { supabase: { url: 'https://evil.com', key: KEY, tables: [] } },
      { supabase: { url: SUPABASE, key: 'sb_secret_abcdefghijklmnop', tables: [] } },
      { supabase: { url: SUPABASE, key: KEY, tables: ['../admin'] } },
    ]) {
      const res = await handleBackend(backendRequest({ token, backends: bad }), env, deps);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'backends' });
    }
    expect(net.calls).toEqual([]);
  });

  it('accepts one backend call per token and answers 409 on replay without fetching', async () => {
    const { env, deps, net } = setup();
    const token = await signToken(claims, SECRET);
    expect((await handleBackend(backendRequest({ token, backends }), env, deps)).status).toBe(200);
    const before = net.calls.length;
    const again = await handleBackend(backendRequest({ token, backends }), env, deps);
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: 'replay' });
    expect(net.calls.length).toBe(before);
  });

  it('does not spend the token on a call rejected for invalid backends', async () => {
    const { env, deps } = setup();
    const token = await signToken(claims, SECRET);
    const bad = await handleBackend(backendRequest({ token, backends: { supabase: { url: 'https://evil.com', key: KEY, tables: [] } } }), env, deps);
    expect(bad.status).toBe(400);
    expect((await handleBackend(backendRequest({ token, backends }), env, deps)).status).toBe(200);
  });

  it('does not spend the token on a call rejected for another IP', async () => {
    const { env, deps } = setup();
    const token = await signToken(claims, SECRET);
    expect((await handleBackend(backendRequest({ token, backends }, '198.51.100.9'), env, deps)).status).toBe(401);
    expect((await handleBackend(backendRequest({ token, backends }), env, deps)).status).toBe(200);
  });
});
