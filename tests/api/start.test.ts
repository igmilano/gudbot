import { describe, expect, it } from 'vitest';
import { handleBundle } from '../../src/api/bundle';
import { handleStart } from '../../src/api/start';
import { planBatches } from '../../src/catalog/index';
import { verifyToken } from '../../src/engine/token';
import { MAX_BUNDLES, MAX_PATH_LENGTH } from '../../src/shared/config';
import type { Env, StartOk } from '../../src/shared/types';
import { dohFake } from '../helpers/doh';
import { memoryKv } from '../helpers/kv';
import { DOH_URL, fakeNet, memoryCache, turnstileReply, TURNSTILE_URL, type Handler } from '../helpers/net';
import { memoryUsage } from '../helpers/usage';

const NOW = Date.parse('2026-11-21T12:00:00Z');
const IP = '203.0.113.7';
const PUBLIC_DNS = { A: ['93.184.216.34'] };
const HOME_HTML = '<!doctype html><html><head><script src="/assets/app.js"></script>'
  + '<script src="https://cdn.other.net/x.js"></script></head><body>hi</body></html>';

function page(body: string, init: ResponseInit = {}): Handler {
  return () => new Response(body, { status: 200, headers: { 'content-type': 'text/html' }, ...init });
}

function siteWithHome(home: Handler): Handler {
  return (url, init) => new URL(url).pathname === '/' ? home(url, init) : new Response('not found', { status: 404 });
}

function redirectTo(location: string): Handler {
  return () => new Response(null, { status: 301, headers: { location } });
}

function setup(opts: { routes?: Record<string, Handler>; captcha?: boolean; dns?: Parameters<typeof dohFake>[1] } = {}) {
  const kv = memoryKv();
  const net = fakeNet({
    [DOH_URL]: dohFake(PUBLIC_DNS, opts.dns),
    [TURNSTILE_URL]: turnstileReply(opts.captcha ?? true),
    'https://ejemplo.com/': siteWithHome(
      page(HOME_HTML, { headers: { 'content-type': 'text/html', 'set-cookie': 'laravel_session=abc; Path=/' } }),
    ),
    ...opts.routes,
  });
  const env: Env = { KV: kv as unknown as KVNamespace, TURNSTILE_SECRET: 'turnstile-secret', TOKEN_SECRET: 'token-secret' };
  const deps = { fetch: net.fetch, now: () => NOW, cache: memoryCache() };
  return { kv, net, env, deps };
}

function startRequest(body: unknown, ip = IP): Request {
  return new Request('https://gudbot.test/api/scan/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

const validBody = { host: 'ejemplo.com', turnstile: 'captcha-token' };

describe('handleStart', () => {
  it('logs the scan start and its failed header checks, not the address', async () => {
    const { env, deps } = setup();
    const usage = memoryUsage();
    const res = await handleStart(startRequest(validBody), { ...env, USAGE: usage }, deps);
    const body = (await res.json()) as StartOk;
    const [start, ...fails] = usage.points;
    expect(start.blobs).toEqual(['start', 'ejemplo.com', expect.stringMatching(/^[0-9a-f]{16}$/), 'laravel,php', body.server]);
    expect(fails.map(p => p.blobs?.[3])).toEqual(body.headerResults.filter(r => r.status === 'fail').map(r => r.id));
    expect(fails.length).toBeGreaterThan(0);
    expect(JSON.stringify(usage.points)).not.toContain(IP);
  });


  it('admits a scan and returns a verifiable token with the batch plan', async () => {
    const { env, deps, kv } = setup();
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(200);
    const body = (await res.json()) as StartOk;

    const verified = await verifyToken(body.token, env.TOKEN_SECRET, IP, Math.floor(NOW / 1000));
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.claims).toMatchObject({ host: 'ejemplo.com', ip: IP, stacks: ['laravel', 'php'], homeStatus: 200, bot: 0 });
    expect(verified.claims.base.status).toBe(404);

    expect(body.host).toBe('ejemplo.com');
    expect(body.stacks).toEqual(['laravel', 'php']);
    expect(body.batches).toBe(planBatches(body.stacks, body.host).length);
    expect(body.bundles).toEqual(['https://ejemplo.com/assets/app.js']);
    expect(body.skippedBundles).toBe(1);
    expect(body.stats.used).toBe(1);
    expect(kv.writes).toBe(3);
    expect(body.page).toBe('https://ejemplo.com/');
    expect(verified.claims.paths).toEqual(['/', '/assets/app.js']);
  });

  it('signs only the page and the bundles it returns, so the bundle endpoint reads nothing else', async () => {
    const { env, deps, net } = setup({ routes: { 'https://ejemplo.com/': (url) => {
      const path = new URL(url).pathname;
      if (path === '/') return new Response(HOME_HTML, { headers: { 'content-type': 'text/html' } });
      if (path === '/assets/app.js') return new Response('console.log(1)');
      return new Response('SECRET=1', { status: path === '/.env' ? 200 : 404 });
    } } });
    const started = (await (await handleStart(startRequest(validBody), env, deps)).json()) as StartOk;
    const bundle = (url: string) => handleBundle(new Request('https://gudbot.test/api/scan/bundle', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'CF-Connecting-IP': IP },
      body: JSON.stringify({ token: started.token, url }),
    }), env, deps);

    const before = net.calls.length;
    expect((await bundle('https://ejemplo.com/.env')).status).toBe(400);
    expect(net.calls.length).toBe(before);
    const page = await bundle(started.page);
    expect(page.status).toBe(200);
    expect(await page.text()).toBe(HOME_HTML);
    const script = await bundle(started.bundles[0]);
    expect(await script.text()).toBe('console.log(1)');
    expect((await bundle(started.page)).status).toBe(409);
  });

  it('resolves relative scripts against the final home URL and signs that page', async () => {
    const html = '<script src="app.js"></script><script src="/root.js"></script>';
    const { env, deps } = setup({
      routes: { 'https://ejemplo.com/': siteWithHome(redirectTo('/es/?a=1')), 'https://ejemplo.com/es/': page(html) },
    });
    const body = (await (await handleStart(startRequest(validBody), env, deps)).json()) as StartOk;
    expect(body.page).toBe('https://ejemplo.com/es/?a=1');
    expect(body.bundles).toEqual(['https://ejemplo.com/es/app.js', 'https://ejemplo.com/root.js']);
    const verified = await verifyToken(body.token, env.TOKEN_SECRET, IP, Math.floor(NOW / 1000));
    expect(verified.ok && verified.claims.paths).toEqual(['/es/?a=1', '/es/app.js', '/root.js']);
  });

  it('leaves a script path longer than 512 characters out of the token and counts it as skipped', async () => {
    const long = `/${'a'.repeat(MAX_PATH_LENGTH)}.js`;
    const html = `<script src="${long}"></script><script src="/ok.js"></script>`;
    const { env, deps } = setup({ routes: { 'https://ejemplo.com/': page(html) } });
    const body = (await (await handleStart(startRequest(validBody), env, deps)).json()) as StartOk;
    expect(body.bundles).toEqual(['https://ejemplo.com/ok.js']);
    expect(body.skippedBundles).toBe(1);
    const verified = await verifyToken(body.token, env.TOKEN_SECRET, IP, Math.floor(NOW / 1000));
    expect(verified.ok && verified.claims.paths).toEqual(['/', '/ok.js']);
    expect(verified.ok && verified.claims.paths.length).toBeLessThanOrEqual(MAX_BUNDLES + 1);
  });

  it('fetches the home and a random 16 hex path on the scanned host', async () => {
    const { env, deps, net } = setup();
    await handleStart(startRequest(validBody), env, deps);
    const siteCalls = net.calls.filter(u => u.startsWith('https://ejemplo.com/'));
    expect(siteCalls[0]).toBe('https://ejemplo.com/');
    expect(siteCalls[1]).toMatch(/^https:\/\/ejemplo\.com\/[0-9a-f]{16}$/);
  });

  it('rejects malformed JSON and invalid hosts with 400 invalid_host', async () => {
    const { env, deps, net, kv } = setup();
    for (const body of ['{not json', { turnstile: 'x' }, { ...validBody, host: '127.0.0.1' }]) {
      const res = await handleStart(startRequest(body), env, deps);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_host' });
    }
    expect(net.calls).toEqual([]);
    expect(kv.writes).toBe(0);
  });

  it('rejects an oversized body with 400 invalid_host before parsing it', async () => {
    const { env, deps, net, kv } = setup();
    const res = await handleStart(startRequest({ ...validBody, pad: 'x'.repeat(20000) }), env, deps);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'invalid_host' });
    expect(net.calls).toEqual([]);
    expect(kv.writes).toBe(0);
  });

  it('rejects a failed captcha with 403 and no KV writes', async () => {
    const { env, deps, kv } = setup({ captcha: false });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'captcha' });
    expect(kv.writes).toBe(0);
  });

  it('rejects a host resolving to a private address with 403 and no KV writes', async () => {
    const { env, deps, kv, net } = setup({ dns: { 'ejemplo.com': { A: ['10.0.0.5'] } } });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'private_host' });
    expect(kv.writes).toBe(0);
    expect(net.calls.some(u => u.startsWith('https://ejemplo.com/'))).toBe(false);
  });

  it('answers 503 unavailable with a short wait when KV throws', async () => {
    const { env, deps, kv, net } = setup();
    kv.failPuts = true;
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'unavailable', retryAfterS: 3 });
    expect(net.calls.some(u => u.startsWith('https://ejemplo.com/'))).toBe(false);
  });

  it.each(['KV', 'TOKEN_SECRET', 'TURNSTILE_SECRET'] as const)('answers 503 unavailable before anything else when %s is missing', async (name) => {
    const { env, deps, net, kv } = setup();
    const res = await handleStart(startRequest(validBody), { ...env, [name]: undefined } as unknown as Env, deps);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'unavailable' });
    expect(net.calls).toEqual([]);
    expect(kv.writes).toBe(0);
  });

  it('passes retryAfterS through on a cooldown', async () => {
    const { env, deps } = setup();
    expect((await handleStart(startRequest(validBody), env, deps)).status).toBe(200);
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'cooldown', retryAfterS: 120 });
  });

  it('sends a Retry-After header with every limit answer', async () => {
    const { env, deps } = setup();
    expect((await handleStart(startRequest(validBody), env, deps)).status).toBe(200);
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.headers.get('retry-after')).toBe('120');
  });

  it('answers 409 with the target host when the home redirects to another site', async () => {
    const { env, deps } = setup({ routes: { 'https://ejemplo.com/': redirectTo('https://otro.com/landing') } });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'redirect', to: 'otro.com' });
  });

  it('follows an apex to www redirect and scans the www host after resolving it', async () => {
    const { env, deps, net } = setup({
      routes: { 'https://ejemplo.com/': redirectTo('https://www.ejemplo.com/'), 'https://www.ejemplo.com/': page(HOME_HTML) },
    });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(200);
    const body = (await res.json()) as StartOk;
    expect(body.host).toBe('www.ejemplo.com');
    expect(body.bundles).toEqual(['https://www.ejemplo.com/assets/app.js']);
    expect(net.calls.some(u => u.startsWith(`${DOH_URL}?name=www.ejemplo.com`))).toBe(true);
    expect(net.calls.filter(u => u.startsWith('https://www.ejemplo.com/'))[1]).toMatch(/^https:\/\/www\.ejemplo\.com\/[0-9a-f]{16}$/);
  });

  it('does not fetch a www host that resolves to a private address', async () => {
    const { env, deps, net } = setup({
      routes: { 'https://ejemplo.com/': redirectTo('https://www.ejemplo.com/'), 'https://www.ejemplo.com/': page(HOME_HTML) },
      dns: { 'www.ejemplo.com': { A: ['127.0.0.1'] } },
    });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'private_host' });
    expect(net.calls.some(u => u.startsWith('https://www.ejemplo.com/'))).toBe(false);
  });

  it('follows up to 3 same-site redirects to reach the home', async () => {
    const hsts = { 'content-type': 'text/html', 'strict-transport-security': 'max-age=31536000' };
    const { env, deps, net } = setup({
      routes: {
        'https://ejemplo.com/': redirectTo('https://www.ejemplo.com/'),
        'https://www.ejemplo.com/': (url) => {
          const path = new URL(url).pathname;
          if (path === '/') return redirectTo('/es/')(url);
          if (path === '/es/') return redirectTo('/es/home')(url);
          return new Response(HOME_HTML, { headers: hsts });
        },
      },
    });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(200);
    const body = (await res.json()) as StartOk;
    expect(body.host).toBe('www.ejemplo.com');
    expect(body.page).toBe('https://www.ejemplo.com/es/home');
    expect(net.calls).toContain('https://www.ejemplo.com/es/home');
    expect(body.headerResults).toContainEqual({ id: 'hsts', status: 'pass' });
    expect(net.calls.filter(u => u.startsWith(`${DOH_URL}?name=www.ejemplo.com`))).toHaveLength(2);
  });

  it('stops after 3 redirects and leaves the header checks unverified', async () => {
    const { env, deps, net } = setup({ routes: { 'https://ejemplo.com/': (url) => redirectTo(`${new URL(url).pathname}x`)(url) } });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(200);
    const body = (await res.json()) as StartOk;
    expect(net.calls.filter(u => u.startsWith('https://ejemplo.com/') && !/[0-9a-f]{16}$/.test(u)))
      .toEqual(['https://ejemplo.com/', 'https://ejemplo.com/x', 'https://ejemplo.com/xx', 'https://ejemplo.com/xxx']);
    expect(body.page).toBe('https://ejemplo.com/xxx');
    expect(body.headerResults.length).toBeGreaterThan(0);
    for (const result of body.headerResults) expect(result).toEqual({ id: result.id, status: 'unknown', reason: 'ambiguous' });
  });

  it('answers 409 when a later redirect leaves the site', async () => {
    const { env, deps } = setup({
      routes: { 'https://ejemplo.com/': redirectTo('https://www.ejemplo.com/'), 'https://www.ejemplo.com/': redirectTo('https://otro.com/') },
    });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'redirect', to: 'otro.com' });
  });

  it('reports header checks as blocked when the home answers a server error', async () => {
    const { env, deps } = setup({ routes: { 'https://ejemplo.com/': page('<html>Bad gateway</html>', { status: 502 }) } });
    const body = (await (await handleStart(startRequest(validBody), env, deps)).json()) as StartOk;
    for (const result of body.headerResults) expect(result).toEqual({ id: result.id, status: 'unknown', reason: 'blocked' });
  });

  it('answers 502 unreachable when the home cannot be fetched', async () => {
    const { env, deps } = setup({ routes: { 'https://ejemplo.com/': () => { throw new TypeError('down'); } } });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'unreachable' });
  });

  it('uses a zero baseline when the random path fails', async () => {
    const { env, deps } = setup({ routes: { 'https://ejemplo.com/': (url: string) => {
      if (url !== 'https://ejemplo.com/') throw new TypeError('down');
      return new Response(HOME_HTML, { headers: { 'content-type': 'text/html' } });
    } } });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(200);
    const verified = await verifyToken(((await res.json()) as StartOk).token, env.TOKEN_SECRET, IP, Math.floor(NOW / 1000));
    expect(verified.ok && verified.claims.base).toEqual({ status: 0, hash: '' });
  });

  it('sees script tags beyond the default body limit of the home', async () => {
    const html = `<html><body>${'x'.repeat(10_000)}<script src="/late.js"></script></body></html>`;
    const { env, deps } = setup({ routes: { 'https://ejemplo.com/': page(html) } });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(((await res.json()) as StartOk).bundles).toEqual(['https://ejemplo.com/late.js']);
  });

  it('reports a missing HSTS header as a failed header check', async () => {
    const { env, deps } = setup();
    const body = (await (await handleStart(startRequest(validBody), env, deps)).json()) as StartOk;
    expect(body.headerResults).toContainEqual(expect.objectContaining({ id: 'hsts', status: 'fail' }));
  });

  it('reports a present HSTS header as a passed header check', async () => {
    const hsts = page(HOME_HTML, { headers: { 'content-type': 'text/html', 'strict-transport-security': 'max-age=31536000' } });
    const { env, deps } = setup({ routes: { 'https://ejemplo.com/': siteWithHome(hsts) } });
    const body = (await (await handleStart(startRequest(validBody), env, deps)).json()) as StartOk;
    expect(body.headerResults).toContainEqual(expect.objectContaining({ id: 'hsts', status: 'pass' }));
  });

  it('shares one cooldown between the apex and the www host', async () => {
    const { env, deps } = setup({ routes: { 'https://www.ejemplo.com/': page(HOME_HTML) } });
    expect((await handleStart(startRequest(validBody), env, deps)).status).toBe(200);
    const res = await handleStart(startRequest({ ...validBody, host: 'www.ejemplo.com' }), env, deps);
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: 'cooldown' });
  });

  it('follows a redirect to the www host written with a trailing dot', async () => {
    const { env, deps } = setup({
      routes: { 'https://ejemplo.com/': redirectTo('https://www.ejemplo.com./'), 'https://www.ejemplo.com/': page(HOME_HTML) },
    });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(200);
    expect(((await res.json()) as StartOk).host).toBe('www.ejemplo.com');
  });

  it('does not follow a redirect from www to a single-label host', async () => {
    const { env, deps, net } = setup({ routes: { 'https://www.ejemplo/': redirectTo('https://ejemplo/') } });
    const res = await handleStart(startRequest({ ...validBody, host: 'www.ejemplo' }), env, deps);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: 'redirect', to: 'ejemplo' });
    expect(net.calls.some(u => u.startsWith('https://ejemplo/'))).toBe(false);
  });

  it('rebuilds a cross-scheme, ported same-host redirect on https without the port', async () => {
    const { env, deps, net } = setup({
      routes: { 'https://ejemplo.com/': siteWithHome(redirectTo('http://ejemplo.com:8080/es/?a=1')), 'https://ejemplo.com/es/': page(HOME_HTML) },
    });
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(200);
    expect(net.calls).toContain('https://ejemplo.com/es/?a=1');
    expect(net.calls.some(u => u.startsWith('http://') || u.includes(':8080'))).toBe(false);
  });

  it('answers 502 unreachable when something throws after admission', async () => {
    const { env, deps, kv } = setup();
    let calls = 0;
    deps.now = () => {
      if (calls++ > 0) throw new Error('clock failure');
      return NOW;
    };
    const res = await handleStart(startRequest(validBody), env, deps);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'unreachable' });
    expect(kv.writes).toBe(3);
  });
});
