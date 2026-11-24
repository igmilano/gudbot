import { describe, expect, it } from 'vitest';
import { fail, noindex, readJsonObject } from '../../src/api/http';

function post(body: BodyInit, headers: Record<string, string> = {}): Request {
  return new Request('https://gudbot.test/api/scan/batch', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body,
    duplex: 'half',
  } as RequestInit);
}

function streamOf(text: string, chunk = 1024): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(offset, offset + chunk));
      offset += chunk;
    },
  });
}

describe('readJsonObject', () => {
  it('parses a JSON object', async () => {
    expect(await readJsonObject(post('{"token":"t","index":1}'))).toEqual({ token: 't', index: 1 });
  });

  it('returns null for arrays, primitives and malformed JSON', async () => {
    for (const body of ['[1]', '"x"', '42', 'null', '{not json', '']) expect(await readJsonObject(post(body)), body).toBeNull();
  });

  it('refuses a declared content-length above 16384 bytes without reading the body', async () => {
    let pulled = false;
    const body = new ReadableStream<Uint8Array>({ pull() { pulled = true; } }, { highWaterMark: 0 });
    expect(await readJsonObject(post(body, { 'content-length': '16385' }))).toBeNull();
    expect(pulled).toBe(false);
  });

  it('refuses a body without content-length once it passes 16384 bytes', async () => {
    const big = JSON.stringify({ token: 'x'.repeat(20000) });
    expect(await readJsonObject(post(streamOf(big)))).toBeNull();
  });

  it('accepts a body of exactly 16384 bytes', async () => {
    const exact = `{"token":"${'x'.repeat(16384 - 12)}"}`;
    expect(exact.length).toBe(16384);
    expect(await readJsonObject(post(streamOf(exact)))).toEqual({ token: 'x'.repeat(16384 - 12) });
  });
});

describe('fail', () => {
  it('mirrors retryAfterS in a Retry-After header', async () => {
    const res = fail(429, 'cooldown', { retryAfterS: 42 });
    expect(res.headers.get('retry-after')).toBe('42');
    expect(await res.json()).toEqual({ error: 'cooldown', retryAfterS: 42 });
    expect(fail(403, 'captcha').headers.has('retry-after')).toBe(false);
  });
});

describe('noindex', () => {
  it('adds X-Robots-Tag and keeps status, headers and body', async () => {
    const res = noindex(new Response('body', { status: 429, headers: { 'Retry-After': '5' } }));
    expect(res.status).toBe(429);
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(res.headers.get('retry-after')).toBe('5');
    expect(await res.text()).toBe('body');
  });
});
