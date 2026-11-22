import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleBundle } from '../../src/api/bundle';
import { signToken, type ScanClaims } from '../../src/engine/token';
import { BUNDLE_LIMIT, PROBE_TIMEOUT_MS, TOKEN_TTL_S, USER_AGENT } from '../../src/shared/config';
import type { Env } from '../../src/shared/types';
import { memoryKv } from '../helpers/kv';
import { fakeNet, memoryCache, type Handler } from '../helpers/net';

const NOW = Date.parse('2026-11-21T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);
const IP = '203.0.113.7';
const SECRET = 'token-secret';
const BUNDLE_URL = 'https://ejemplo.com/assets/app.js';

const claims: ScanClaims = {
  host: 'ejemplo.com', ip: IP, stacks: ['vite'], server: 'nginx',
  base: { status: 404, hash: '00000000' }, homeStatus: 200, bot: 0, exp: NOW_S + TOKEN_TTL_S,
  paths: ['/', '/assets/app.js', '/assets/app.js?v=3'],
};

function setup(routes: Record<string, Handler> = {}) {
  const inits: { url: string; init?: RequestInit }[] = [];
  const net = fakeNet(Object.fromEntries(Object.entries(routes).map(([prefix, handler]) => [
    prefix,
    (url: string, init?: RequestInit) => {
      inits.push({ url, init });
      return handler(url, init);
    },
  ])));
  const env: Env = { KV: memoryKv() as unknown as KVNamespace, TURNSTILE_SECRET: 'turnstile-secret', TOKEN_SECRET: SECRET };
  return { net, env, inits, deps: { fetch: net.fetch, now: () => NOW, cache: memoryCache() } };
}

function bundleRequest(body: unknown, ip = IP): Request {
  return new Request('https://gudbot.test/api/scan/bundle', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'CF-Connecting-IP': ip },
    body: JSON.stringify(body),
  });
}

const scriptReply: Handler = (_url, init) =>
  init?.method === 'HEAD' ? new Response(null, { status: 404 }) : new Response('console.log(1)', { status: 200 });

afterEach(() => {
  vi.useRealTimers();
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(r => { resolve = r; });
  return { promise, resolve };
}

function hangUntilAborted(init?: RequestInit): Promise<Response> {
  return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
}

describe('handleBundle', () => {
  it('streams the bundle as plain text with safe headers', async () => {
    const { env, deps, inits } = setup({ 'https://ejemplo.com/': scriptReply });
    const token = await signToken(claims, SECRET);
    const res = await handleBundle(bundleRequest({ token, url: BUNDLE_URL }), env, deps);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('console.log(1)');
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('x-gudbot-map')).toBe('absent');

    const get = inits.find(c => c.init?.method !== 'HEAD')!;
    expect(get.url).toBe(BUNDLE_URL);
    expect(get.init?.redirect).toBe('manual');
    expect(new Headers(get.init?.headers).get('user-agent')).toBe(USER_AGENT);
  });

  it('fetches the page HTML without a source map request', async () => {
    const { env, deps, inits } = setup({ 'https://ejemplo.com/': () => new Response('<html></html>', { status: 200 }) });
    const token = await signToken(claims, SECRET);
    const res = await handleBundle(bundleRequest({ token, url: 'https://ejemplo.com/' }), env, deps);
    expect(await res.text()).toBe('<html></html>');
    expect(res.headers.get('x-gudbot-map')).toBe('absent');
    expect(inits.map(c => c.url)).toEqual(['https://ejemplo.com/']);
  });

  it('rejects a URL on another host with 400 url and fetches nothing', async () => {
    const { env, deps, net } = setup();
    const token = await signToken(claims, SECRET);
    for (const url of [
      'https://otro.com/app.js',
      'https://www.ejemplo.com/app.js',
      'https://ejemplo.com.otro.com/app.js',
      'https://api.ejemplo.com/app.js',
      'https://ejemplo.com@otro.com/app.js',
      'https://127.0.0.1/app.js',
    ]) {
      const res = await handleBundle(bundleRequest({ token, url }), env, deps);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'url' });
    }
    expect(net.calls).toEqual([]);
  });

  it('rejects http, explicit ports, credentials and non-string URLs with 400 url', async () => {
    const { env, deps, net } = setup();
    const token = await signToken(claims, SECRET);
    for (const url of [
      'http://ejemplo.com/app.js',
      'https://ejemplo.com:8443/app.js',
      'https://ejemplo.com:443/app.js',
      'https://user:pass@ejemplo.com/app.js',
      'ftp://ejemplo.com/app.js',
      '/app.js',
      42,
      null,
    ]) {
      const res = await handleBundle(bundleRequest({ token, url }), env, deps);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'url' });
    }
    expect(net.calls).toEqual([]);
  });

  it('cuts a 2 MB body at BUNDLE_LIMIT and cancels the upstream', async () => {
    let cancelled = false;
    let pulled = 0;
    const chunk = new Uint8Array(64 * 1024).fill(97);
    const upstream = () => new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulled >= 2 * 1024 * 1024) return controller.close();
        pulled += chunk.length;
        controller.enqueue(chunk.slice());
      },
      cancel() {
        cancelled = true;
      },
    });
    const { env, deps } = setup({
      'https://ejemplo.com/': (_url, init) =>
        init?.method === 'HEAD' ? new Response(null, { status: 404 }) : new Response(upstream(), { status: 200 }),
    });
    const token = await signToken(claims, SECRET);
    const res = await handleBundle(bundleRequest({ token, url: BUNDLE_URL }), env, deps);
    expect(res.status).toBe(200);
    expect((await res.arrayBuffer()).byteLength).toBe(BUNDLE_LIMIT);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(2 * 1024 * 1024);
  });

  it('rejects an invalid token with 401 and fetches nothing', async () => {
    const { env, deps, net } = setup({ 'https://ejemplo.com/': scriptReply });
    const forged = await signToken(claims, 'other-secret');
    for (const body of [{ url: BUNDLE_URL }, { token: forged, url: BUNDLE_URL }, { token: 'garbage', url: BUNDLE_URL }]) {
      const res = await handleBundle(bundleRequest(body), env, deps);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'token' });
    }
    expect(net.calls).toEqual([]);
  });

  it('rejects a token used from another IP with 401 ip', async () => {
    const { env, deps } = setup({ 'https://ejemplo.com/': scriptReply });
    const token = await signToken(claims, SECRET);
    const res = await handleBundle(bundleRequest({ token, url: BUNDLE_URL }, '198.51.100.9'), env, deps);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'ip' });
  });

  it('reports a source map that answers 200 as present', async () => {
    const { env, deps, inits } = setup({
      'https://ejemplo.com/': (url, init) => init?.method === 'HEAD'
        ? new Response(null, { status: url.endsWith('.map') ? 200 : 404, headers: { 'content-type': 'application/json' } })
        : new Response('x', { status: 200 }),
    });
    const token = await signToken(claims, SECRET);
    const res = await handleBundle(bundleRequest({ token, url: `${BUNDLE_URL}?v=3#top` }), env, deps);
    expect(res.headers.get('x-gudbot-map')).toBe('present');
    const head = inits.find(c => c.init?.method === 'HEAD')!;
    expect(head.url).toBe(`${BUNDLE_URL}.map`);
    expect(head.init?.redirect).toBe('manual');
  });

  it('does not take an HTML page served for any path as a source map', async () => {
    const { env, deps } = setup({
      'https://ejemplo.com/': () => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } }),
    });
    const token = await signToken(claims, SECRET);
    const res = await handleBundle(bundleRequest({ token, url: BUNDLE_URL }), env, deps);
    expect(res.headers.get('x-gudbot-map')).toBe('absent');
  });

  it('answers 502 unreachable when the upstream is not 200', async () => {
    for (const status of [301, 404, 500]) {
      const { env, deps } = setup({
        'https://ejemplo.com/': () => new Response('nope', { status, headers: { location: 'https://otro.com/' } }),
      });
      const token = await signToken(claims, SECRET);
      const res = await handleBundle(bundleRequest({ token, url: BUNDLE_URL }), env, deps);
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'unreachable' });
    }
  });

  it('answers 502 unreachable when the network fails', async () => {
    const { env, deps } = setup();
    const token = await signToken(claims, SECRET);
    const res = await handleBundle(bundleRequest({ token, url: BUNDLE_URL }), env, deps);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'unreachable' });
  });

  it('rejects an expired token with 401 expired', async () => {
    const { env, deps, net } = setup({ 'https://ejemplo.com/': scriptReply });
    deps.now = () => NOW + (TOKEN_TTL_S + 1) * 1000;
    const token = await signToken(claims, SECRET);
    const res = await handleBundle(bundleRequest({ token, url: BUNDLE_URL }), env, deps);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'expired' });
    expect(net.calls).toEqual([]);
  });

  it('allows each path of the token once, then answers 409 replay without fetching', async () => {
    const { env, deps, net } = setup({ 'https://ejemplo.com/': scriptReply });
    const token = await signToken(claims, SECRET);
    const sig = token.split('.')[1];
    expect((await handleBundle(bundleRequest({ token, url: 'https://otro.com/x.js' }), env, deps)).status).toBe(400);
    for (const path of claims.paths) {
      const res = await handleBundle(bundleRequest({ token, url: `https://ejemplo.com${path}` }), env, deps);
      expect(res.status).toBe(200);
      await res.text();
    }
    const callsBefore = net.calls.length;
    for (const path of claims.paths) {
      const res = await handleBundle(bundleRequest({ token, url: `https://ejemplo.com${path}` }), env, deps);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'replay' });
    }
    expect(net.calls.length).toBe(callsBefore);
    expect([...deps.cache.store.keys()]).toEqual(claims.paths.map((_, i) => `https://replay.invalid/bundle/${sig}/${i}`));
    expect(deps.cache.store.get(`https://replay.invalid/bundle/${sig}/0`)?.headers.get('cache-control'))
      .toBe(`max-age=${TOKEN_TTL_S}`);

    const other = await signToken({ ...claims, bot: 1 }, SECRET);
    expect((await handleBundle(bundleRequest({ token: other, url: BUNDLE_URL }), env, deps)).status).toBe(200);
  });

  it('rejects any path the token does not list with 400 url and fetches nothing', async () => {
    const { env, deps, net } = setup({ 'https://ejemplo.com/': scriptReply });
    const token = await signToken(claims, SECRET);
    for (const url of [
      'https://ejemplo.com/.env',
      'https://ejemplo.com/.git/config',
      'https://ejemplo.com/assets/app.js?x=1',
      'https://ejemplo.com/assets/app.js?v=3&x=1',
      'https://ejemplo.com/assets/app.js/',
      'https://ejemplo.com/assets/app.js.map',
      'https://ejemplo.com/assets/app',
      'https://ejemplo.com/assets/',
      'https://ejemplo.com/ASSETS/app.js',
      'https://ejemplo.com/assets/%61pp.js',
      'https://ejemplo.com/assets/app%2Ejs',
      'https://ejemplo.com/assets/app.js%3Fv=3',
      'https://ejemplo.com/assets/app.js/../../.env',
      'https://ejemplo.com/%2e%2e/.env',
      'https://ejemplo.com/assets/%2e%2e/.env',
      'https://ejemplo.com//assets/app.js',
      'https://ejemplo.com//otro.com/assets/app.js',
      'https://ejemplo.com/assets\\..\\.env',
      'https://ejemplo.com/index.html',
      'https://ejemplo.com/?x=1',
      '/assets/app.js',
      '//ejemplo.com/assets/app.js',
      'assets/app.js',
      'https://otro.com/assets/app.js',
      'https://otro.com/',
    ]) {
      const res = await handleBundle(bundleRequest({ token, url }), env, deps);
      expect(res.status, url).toBe(400);
      expect(await res.json()).toEqual({ error: 'url' });
    }
    expect(net.calls).toEqual([]);
    expect(deps.cache.store.size).toBe(0);
  });

  it('fetches exactly the listed path when the URL spells it in another way', async () => {
    const { env, deps, inits } = setup({ 'https://ejemplo.com/': scriptReply });
    const token = await signToken(claims, SECRET);
    const res = await handleBundle(bundleRequest({ token, url: 'https://EJEMPLO.com/assets/./x/../app.js#frag' }), env, deps);
    expect(res.status).toBe(200);
    await res.text();
    expect(inits.find(c => c.init?.method !== 'HEAD')?.url).toBe(BUNDLE_URL);
  });

  it('rejects every path when the token lists none', async () => {
    const { env, deps, net } = setup({ 'https://ejemplo.com/': scriptReply });
    const { paths: _paths, ...withoutPaths } = claims;
    for (const token of [
      await signToken({ ...claims, paths: [] }, SECRET),
      await signToken(withoutPaths as ScanClaims, SECRET),
    ]) {
      const res = await handleBundle(bundleRequest({ token, url: 'https://ejemplo.com/' }), env, deps);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'url' });
    }
    expect(net.calls).toEqual([]);
  });

  it('answers 502 unreachable when the upstream headers do not arrive in time', async () => {
    vi.useFakeTimers();
    const called = deferred();
    const { env, deps } = setup({
      'https://ejemplo.com/': (_url, init) => {
        if (init?.method !== 'HEAD') called.resolve();
        return hangUntilAborted(init);
      },
    });
    const token = await signToken(claims, SECRET);
    const pending = handleBundle(bundleRequest({ token, url: BUNDLE_URL }), env, deps);
    await called.promise;
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
    const res = await pending;
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'unreachable' });
  });

  it('reports the map as absent when its HEAD hangs, without losing the bundle', async () => {
    vi.useFakeTimers();
    const headCalled = deferred();
    const { env, deps } = setup({
      'https://ejemplo.com/': (_url, init) => {
        if (init?.method !== 'HEAD') return new Response('console.log(1)', { status: 200 });
        headCalled.resolve();
        return hangUntilAborted(init);
      },
    });
    const token = await signToken(claims, SECRET);
    const pending = handleBundle(bundleRequest({ token, url: BUNDLE_URL }), env, deps);
    await headCalled.promise;
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
    const res = await pending;
    expect(res.status).toBe(200);
    expect(res.headers.get('x-gudbot-map')).toBe('absent');
    expect(await res.text()).toBe('console.log(1)');
  });

  it('ends a body that is still flowing 10 seconds after the headers and cancels the upstream', async () => {
    vi.useFakeTimers();
    let cancelled = false;
    const { env, deps } = setup({
      'https://ejemplo.com/': (_url, init) => init?.method === 'HEAD'
        ? new Response(null, { status: 404 })
        : new Response(new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('partial'));
          },
          cancel() {
            cancelled = true;
          },
        }), { status: 200 }),
    });
    const token = await signToken(claims, SECRET);
    const res = await handleBundle(bundleRequest({ token, url: BUNDLE_URL }), env, deps);
    expect(res.status).toBe(200);
    const text = res.text();
    await vi.advanceTimersByTimeAsync(10000);
    expect(await text).toBe('partial');
    expect(cancelled).toBe(true);
  });
});
