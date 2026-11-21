import { BODY_LIMIT, PROBE_TIMEOUT_MS, USER_AGENT } from '../shared/config';

export interface Fetched { status: number; headers: Headers; body: string; hash: string; location?: string }
export type ProbeError = { error: 'timeout' | 'network' };

// Workers open at most 6 connections at once; a queued request would spend its timeout before it starts.
export const MAX_IN_FLIGHT = 6;

interface ProbeOptions {
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
  userAgent?: string;
  limit?: number;
}

export function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

async function readLimited(res: Response, limit: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    const piece = value.subarray(0, limit - size);
    chunks.push(piece);
    size += piece.length;
  }
  if (size >= limit) await reader.cancel().catch(() => {});
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) { bytes.set(c, offset); offset += c.length; }
  // A multi-byte character cut at the limit decodes to U+FFFD, which keeps body.length <= limit.
  return new TextDecoder().decode(bytes);
}

function requestHeaders(opts: ProbeOptions): Headers {
  const headers = new Headers();
  let callerAgent: string | undefined;
  for (const [name, value] of Object.entries(opts.headers ?? {})) {
    if (name.toLowerCase() === 'user-agent') callerAgent = value;
    else headers.set(name, value);
  }
  headers.set('user-agent', opts.userAgent ?? callerAgent ?? USER_AGENT);
  return headers;
}

export function limiter(max: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async task => {
    if (active < max) active++;
    else await new Promise<void>(resolve => waiting.push(resolve));
    try {
      return await task();
    } finally {
      // The slot passes straight to the next waiter, so `active` only drops when nobody is queued.
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}

export async function probeFetch(url: string, opts: ProbeOptions, fetchFn: typeof fetch): Promise<Fetched | ProbeError> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<ProbeError>(resolve => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ error: 'timeout' });
    }, PROBE_TIMEOUT_MS);
  });

  const run = async (): Promise<Fetched | ProbeError> => {
    try {
      const res = await fetchFn(url, {
        method: opts.method ?? 'GET',
        redirect: 'manual',
        headers: requestHeaders(opts),
        signal: controller.signal,
      });
      const body = await readLimited(res, opts.limit ?? BODY_LIMIT);
      const location = res.headers.get('location') ?? undefined;
      return { status: res.status, headers: res.headers, body, hash: hashText(body), ...(location !== undefined && { location }) };
    } catch {
      return { error: controller.signal.aborted ? 'timeout' : 'network' };
    }
  };

  try {
    return await Promise.race([run(), timeout]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}
