import { afterEach, describe, expect, it, vi } from 'vitest';
import { BODY_LIMIT, PROBE_TIMEOUT_MS, USER_AGENT } from '../../src/shared/config';
import { hashText, probeFetch, type Fetched } from '../../src/engine/fetcher';

function fakeFetch(respond: (req: Request) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return respond(new Request(String(input), init));
  }) as typeof fetch;
  return { fn, calls };
}

describe('hashText', () => {
  it('computes 32-bit FNV-1a as 8 hex chars', () => {
    expect(hashText('')).toBe('811c9dc5');
    expect(hashText('a')).toBe('e40c292c');
    expect(hashText('foobar')).toBe('bf9cf968');
  });
});

describe('probeFetch', () => {
  afterEach(() => vi.useRealTimers());

  it('uses manual redirects and returns the location on a 301', async () => {
    const { fn, calls } = fakeFetch(() => new Response(null, { status: 301, headers: { location: '/login' } }));
    const got = await probeFetch('https://ejemplo.com/.env', {}, fn) as Fetched;
    expect(calls[0].init.redirect).toBe('manual');
    expect(calls[0].init.method).toBe('GET');
    expect(got.status).toBe(301);
    expect(got.location).toBe('/login');
    expect(got.body).toBe('');
  });

  it('omits location when the header is absent', async () => {
    const { fn } = fakeFetch(() => new Response('ok', { status: 200 }));
    const got = await probeFetch('https://ejemplo.com/', {}, fn) as Fetched;
    expect(got.location).toBeUndefined();
    expect(got.body).toBe('ok');
    expect(got.hash).toBe(hashText('ok'));
  });

  it('sends USER_AGENT by default and the given userAgent otherwise', async () => {
    const { fn, calls } = fakeFetch(() => new Response('ok'));
    await probeFetch('https://ejemplo.com/', { headers: { origin: 'https://evil.test' } }, fn);
    await probeFetch('https://ejemplo.com/', { userAgent: 'GPTBot' }, fn);
    const first = new Headers(calls[0].init.headers);
    expect(first.get('user-agent')).toBe(USER_AGENT);
    expect(first.get('origin')).toBe('https://evil.test');
    expect(new Headers(calls[1].init.headers).get('user-agent')).toBe('GPTBot');
  });

  it('never duplicates a caller-supplied user-agent header', async () => {
    const { fn, calls } = fakeFetch(() => new Response('ok'));
    await probeFetch('https://ejemplo.com/', { headers: { 'User-Agent': 'Custom/1', 'user-agent': 'Custom/2' } }, fn);
    await probeFetch('https://ejemplo.com/', { headers: { 'User-Agent': 'Custom/1' }, userAgent: 'GPTBot' }, fn);
    expect(new Headers(calls[0].init.headers).get('user-agent')).toBe('Custom/2');
    expect(new Headers(calls[1].init.headers).get('user-agent')).toBe('GPTBot');
  });

  it('passes the HEAD method through', async () => {
    const { fn, calls } = fakeFetch(() => new Response(null, { status: 200 }));
    await probeFetch('https://ejemplo.com/', { method: 'HEAD' }, fn);
    expect(calls[0].init.method).toBe('HEAD');
  });

  it('reads at most BODY_LIMIT bytes of a 1 MB body and cancels the stream', async () => {
    const chunk = new Uint8Array(1024).fill(65);
    let sent = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= 1024 * 1024) return controller.close();
        sent += chunk.length;
        controller.enqueue(chunk);
      },
      cancel() { cancelled = true; },
    });
    const { fn } = fakeFetch(() => new Response(stream, { status: 200 }));
    const got = await probeFetch('https://ejemplo.com/big', {}, fn) as Fetched;
    expect(got.body.length).toBeLessThanOrEqual(BODY_LIMIT);
    expect(got.body.length).toBeGreaterThan(0);
    expect(cancelled).toBe(true);
    expect(sent).toBeLessThan(1024 * 1024);
  });

  it('honors a custom limit', async () => {
    const { fn } = fakeFetch(() => new Response('x'.repeat(100)));
    const got = await probeFetch('https://ejemplo.com/', { limit: 10 }, fn) as Fetched;
    expect(got.body).toBe('x'.repeat(10));
  });

  it('returns a timeout error when fetch does not resolve in time', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fn = ((_url: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }) as typeof fetch;
    const pending = probeFetch('https://ejemplo.com/', {}, fn);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
    expect(await pending).toEqual({ error: 'timeout' });
    expect(signal!.aborted).toBe(true);
  });

  it('returns a timeout error when the body stream stalls', async () => {
    vi.useFakeTimers();
    const stalled = new ReadableStream<Uint8Array>({ pull: () => new Promise<void>(() => {}) });
    const { fn } = fakeFetch(() => new Response(stalled, { status: 200 }));
    const pending = probeFetch('https://ejemplo.com/', {}, fn);
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS);
    expect(await pending).toEqual({ error: 'timeout' });
  });

  it('returns a network error when fetch throws', async () => {
    const fn = (async () => { throw new TypeError('connection refused'); }) as typeof fetch;
    expect(await probeFetch('https://ejemplo.com/', {}, fn)).toEqual({ error: 'network' });
  });
});
