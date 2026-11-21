export type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

export interface FakeNet {
  fetch: typeof fetch;
  calls: string[];
}

export const TURNSTILE_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const DOH_URL = 'https://cloudflare-dns.com/dns-query';

export function turnstileReply(success: boolean): Handler {
  return () => Response.json({ success });
}

export function memoryCache() {
  const store = new Map<string, Response>();
  return {
    store,
    async match(key: string) {
      return store.get(key)?.clone();
    },
    async put(key: string, res: Response) {
      store.set(key, res);
    },
  };
}

/** Routes each request to the handler with the longest matching URL prefix; unrouted URLs fail like a dead network. */
export function fakeNet(routes: Record<string, Handler>): FakeNet {
  const calls: string[] = [];
  const prefixes = Object.keys(routes).sort((a, b) => b.length - a.length);
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    const prefix = prefixes.find(p => url.startsWith(p));
    if (prefix === undefined) throw new TypeError(`fetch failed: ${url}`);
    return routes[prefix](url, init);
  }) as typeof fetch;
  return { fetch: fetchFn, calls };
}
