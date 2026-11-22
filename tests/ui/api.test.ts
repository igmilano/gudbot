import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Stats } from '../../src/shared/types';
import { api, reportApi } from '../../src/ui/api';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function stubFetch(respond: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => respond(String(input), init));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api', () => {
  it('reads the stats', async () => {
    const stats: Stats = { day: '2026-11-21', used: 88, total: 4830, limit: 300, resetsAt: '2026-11-22T00:00:00Z' };
    const fetchMock = stubFetch(() => json(stats));
    expect(await api.getStats()).toEqual(stats);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/stats');
  });

  it('rejects when the stats are not available', async () => {
    stubFetch(() => json({ error: 'internal' }, 500));
    await expect(api.getStats()).rejects.toThrow();
  });

  it('posts the scan start with consent and returns the body', async () => {
    const ok = { token: 'tk', host: 'ejemplo.com' };
    const fetchMock = stubFetch(() => json(ok));
    expect(await api.startScan('ejemplo.com', 'ts-token')).toEqual(ok);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/scan/start');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ host: 'ejemplo.com', turnstile: 'ts-token', consent: true });
  });

  it('posts batch and backend calls to their endpoints', async () => {
    const fetchMock = stubFetch(() => json({ results: [{ id: 'env-file', status: 'pass' }] }));
    expect(await api.runBatchCall('tk', 2)).toEqual({ results: [{ id: 'env-file', status: 'pass' }] });
    expect(await api.probeBackends('tk', { supabase: { url: 'https://x.supabase.co', key: 'k', tables: [] } }))
      .toEqual({ results: [{ id: 'env-file', status: 'pass' }] });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/scan/batch', '/api/scan/backend']);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ token: 'tk', index: 2 });
  });

  it('passes a JSON error through from a non-2xx status', async () => {
    stubFetch(() => json({ error: 'cooldown', retryAfterS: 90 }, 429));
    expect(await api.startScan('ejemplo.com', 't')).toEqual({ error: 'cooldown', to: undefined, retryAfterS: 90 });
  });

  it('keeps the redirect target of an error', async () => {
    stubFetch(() => json({ error: 'redirect', to: 'www.ejemplo.com' }, 409));
    expect(await api.startScan('ejemplo.com', 't')).toMatchObject({ error: 'redirect', to: 'www.ejemplo.com' });
  });

  it('turns a network failure into a network error', async () => {
    stubFetch(() => { throw new TypeError('Failed to fetch'); });
    expect(await api.runBatchCall('tk', 0)).toEqual({ error: 'network' });
    expect(await api.fetchBundle('tk', 'https://ejemplo.com/a.js')).toEqual({ error: 'network' });
  });

  it('reports an error body that is not JSON as unexpected', async () => {
    stubFetch(() => new Response('<html>Bad gateway</html>', { status: 502 }));
    expect(await api.runBatchCall('tk', 0)).toEqual({ error: 'unexpected' });
  });

  it('returns the bundle text and whether it has a source map', async () => {
    stubFetch((_, init) => {
      const { url } = JSON.parse(String(init?.body)) as { url: string };
      return new Response('console.log(1)', { headers: { 'x-gudbot-map': url.endsWith('a.js') ? 'present' : 'absent' } });
    });
    expect(await api.fetchBundle('tk', 'https://ejemplo.com/a.js')).toEqual({ text: 'console.log(1)', hasMap: true });
    expect(await api.fetchBundle('tk', 'https://ejemplo.com/b.js')).toEqual({ text: 'console.log(1)', hasMap: false });
  });

  it('passes a bundle error through', async () => {
    stubFetch(() => json({ error: 'expired' }, 401));
    expect(await api.fetchBundle('tk', 'https://ejemplo.com/a.js')).toMatchObject({ error: 'expired' });
  });
});

describe('reportApi', () => {
  it('posts the token and results of a share', async () => {
    const fetchMock = stubFetch(() => json({ id: 'AbCdEfGhIjKlMnOpQrStUv' }));
    expect(await reportApi.shareReport('tk', [{ id: 'env-file', status: 'fail' }], 1)).toEqual({ id: 'AbCdEfGhIjKlMnOpQrStUv' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/report');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ token: 'tk', results: [{ id: 'env-file', status: 'fail' }], skippedBundles: 1 });
  });

  it('reads a stored report', async () => {
    const stored = { host: 'ejemplo.com', stacks: [], server: 'nginx', bot: 1, results: [], skippedBundles: 0, createdAt: '2026-11-21T12:00:00.000Z' };
    const fetchMock = stubFetch(() => json(stored));
    expect(await reportApi.getReport('AbCdEfGhIjKlMnOpQrStUv')).toEqual(stored);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/report/AbCdEfGhIjKlMnOpQrStUv');
  });

  it('passes not_found and network failures through', async () => {
    stubFetch(() => json({ error: 'not_found' }, 404));
    expect(await reportApi.getReport('AbCdEfGhIjKlMnOpQrStUv')).toMatchObject({ error: 'not_found' });
    stubFetch(() => { throw new TypeError('Failed to fetch'); });
    expect(await reportApi.getReport('AbCdEfGhIjKlMnOpQrStUv')).toEqual({ error: 'network' });
  });
});
