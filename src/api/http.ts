export interface Deps {
  fetch: typeof fetch;
  now: () => number;
  cache: { match(k: string): Promise<Response | undefined>; put(k: string, r: Response): Promise<void> };
}

type ApiError =
  | 'invalid_host' | 'captcha' | 'private_host' | 'rate_ip' | 'cooldown' | 'quota'
  | 'unreachable' | 'redirect' | 'replay' | 'token' | 'expired' | 'ip' | 'index' | 'unavailable' | 'backends' | 'url'
  | 'report' | 'packages';

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers });
}

export function fail(status: number, error: ApiError, extra: { to?: string; retryAfterS?: number } = {}): Response {
  const headers: Record<string, string> = extra.retryAfterS === undefined ? {} : { 'Retry-After': String(extra.retryAfterS) };
  return json({ error, ...extra }, status, headers);
}

export function noindex(res: Response): Response {
  const headers = new Headers(res.headers);
  headers.set('X-Robots-Tag', 'noindex');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export function clientIp(req: Request): string {
  return req.headers.get('CF-Connecting-IP') ?? 'unknown';
}

// Request bodies are a token and a few short fields; parsing a larger one would only burn the CPU budget.
const BODY_MAX = 16384;

async function readCapped(req: Request): Promise<string | null> {
  if (Number(req.headers.get('content-length')) > BODY_MAX) return null;
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > BODY_MAX) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder().decode(bytes);
}

export async function readJsonObject(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const text = await readCapped(req);
    if (text === null) return null;
    const body: unknown = JSON.parse(text);
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
