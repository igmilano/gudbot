import { describe, expect, it } from 'vitest';
import { verifyTurnstile } from '../../src/engine/turnstile';

function fakeFetch(respond: () => Response) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init });
    return respond();
  }) as typeof fetch;
  return { fn, calls };
}

describe('verifyTurnstile', () => {
  it('returns true when siteverify answers success', async () => {
    const f = fakeFetch(() => Response.json({ success: true }));
    expect(await verifyTurnstile('tok', 'sec', '1.2.3.4', f.fn)).toBe(true);
  });

  it('returns false when siteverify answers failure', async () => {
    const f = fakeFetch(() => Response.json({ success: false }));
    expect(await verifyTurnstile('tok', 'sec', '1.2.3.4', f.fn)).toBe(false);
  });

  it('returns false on HTTP 500', async () => {
    const f = fakeFetch(() => new Response('oops', { status: 500 }));
    expect(await verifyTurnstile('tok', 'sec', '1.2.3.4', f.fn)).toBe(false);
  });

  it('returns false when fetch throws', async () => {
    const f = fakeFetch(() => { throw new Error('network down'); });
    expect(await verifyTurnstile('tok', 'sec', '1.2.3.4', f.fn)).toBe(false);
  });

  it('POSTs a form-encoded body with secret, response and remoteip to siteverify', async () => {
    const f = fakeFetch(() => Response.json({ success: true }));
    await verifyTurnstile('tok', 'sec', '1.2.3.4', f.fn);
    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBeInstanceOf(URLSearchParams);
    const body = init?.body as URLSearchParams;
    expect(body.get('secret')).toBe('sec');
    expect(body.get('response')).toBe('tok');
    expect(body.get('remoteip')).toBe('1.2.3.4');
  });
});
