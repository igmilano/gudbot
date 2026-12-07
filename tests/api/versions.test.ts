import { describe, expect, it } from 'vitest';
import { handleVersions } from '../../src/api/versions';
import { OSV_URL } from '../../src/engine/osv';
import { signToken, type ScanClaims } from '../../src/engine/token';
import { TOKEN_TTL_S } from '../../src/shared/config';
import type { Env } from '../../src/shared/types';
import { memoryKv } from '../helpers/kv';
import { fakeNet, memoryCache } from '../helpers/net';
import { memoryUsage } from '../helpers/usage';

const NOW = Date.parse('2026-12-07T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);
const IP = '203.0.113.7';
const SECRET = 'token-secret';

const claims: ScanClaims = {
  host: 'ejemplo.com', ip: IP, stacks: ['next'], server: 'unknown',
  base: { status: 404, hash: '00000000' }, homeStatus: 200, bot: 0, exp: NOW_S + TOKEN_TTL_S, paths: ['/'],
};

const ADVISORY = { id: 'GHSA-2464-fhr4-w9xw', database_specific: { severity: 'CRITICAL' },
  affected: [{ package: { name: 'next', ecosystem: 'npm' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '10.0.0' }, { fixed: '15.5.28' }] }] }] };

function setup() {
  const net = fakeNet({ [OSV_URL]: () => Response.json({ vulns: [ADVISORY] }) });
  const usage = memoryUsage();
  const env: Env = { KV: memoryKv() as unknown as KVNamespace, TURNSTILE_SECRET: 'turnstile-secret', TOKEN_SECRET: SECRET, USAGE: usage };
  return { net, usage, env, deps: { fetch: net.fetch, now: () => NOW, cache: memoryCache() } };
}

function versionsRequest(body: unknown, ip = IP): Request {
  return new Request('https://gudbot.test/api/scan/versions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify(body),
  });
}

describe('handleVersions', () => {
  it('checks the Next.js version against OSV and logs the failure', async () => {
    const { env, deps, usage } = setup();
    const token = await signToken(claims, SECRET);
    const res = await handleVersions(versionsRequest({ token, packages: { next: '15.5.27' } }), env, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ results: [
      { id: 'next-cve', status: 'fail', severity: 'critical', evidence: '15.5.27 → 15.5.28 · GHSA-2464-fhr4-w9xw' },
    ] });
    expect(usage.points.map(p => p.blobs?.[3])).toEqual(['next-cve']);
  });

  it('rejects anything but a single valid next version, before asking OSV', async () => {
    const { env, deps, net } = setup();
    const token = await signToken(claims, SECRET);
    for (const packages of [undefined, {}, { next: 'latest' }, { next: '15.5.27', react: '19.0.0' }, ['15.5.27'], { next: 15 }]) {
      const res = await handleVersions(versionsRequest({ token, packages }), env, deps);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'packages' });
    }
    expect(net.calls).toEqual([]);
  });

  it('answers once per scan', async () => {
    const { env, deps } = setup();
    const token = await signToken(claims, SECRET);
    expect((await handleVersions(versionsRequest({ token, packages: { next: '15.5.27' } }), env, deps)).status).toBe(200);
    const res = await handleVersions(versionsRequest({ token, packages: { next: '15.5.27' } }), env, deps);
    expect(res.status).toBe(409);
  });

  it('rejects a forged token or another IP', async () => {
    const { env, deps } = setup();
    const forged = await signToken(claims, 'other-secret');
    expect((await handleVersions(versionsRequest({ token: forged, packages: { next: '15.5.27' } }), env, deps)).status).toBe(401);
    const token = await signToken(claims, SECRET);
    expect(await (await handleVersions(versionsRequest({ token, packages: { next: '15.5.27' } }, '198.51.100.9'), env, deps)).json()).toEqual({ error: 'ip' });
  });
});
