import { normalizeHost } from '../engine/guard';
import { verifyToken, type ScanClaims } from '../engine/token';
import { BUNDLE_LIMIT, PROBE_TIMEOUT_MS, TOKEN_TTL_S, USER_AGENT } from '../shared/config';
import type { Env } from '../shared/types';
import { clientIp, fail, readJsonObject, type Deps } from './http';

const BUNDLE_BODY_TIMEOUT_MS = 10000;

/**
 * Returns the index in `claims.paths` of the requested URL, or -1. Only the page and the bundles that `start`
 * signed into the token can be fetched, so the endpoint never reads any other file of the scanned host.
 */
function allowedPath(input: unknown, claims: ScanClaims): number {
  if (typeof input !== 'string' || !Array.isArray(claims.paths)) return -1;
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return -1;
  }
  if (url.protocol !== 'https:') return -1;
  // normalizeHost also rejects explicit ports (even ":443"), credentials and IP literals on the raw string.
  const normalized = normalizeHost(input);
  if (!normalized.ok || normalized.host !== claims.host) return -1;
  return claims.paths.indexOf(url.pathname + url.search);
}

// One fetch per signed path; concurrent requests can at worst repeat one of those paths.
async function claimPath(sig: string, index: number, cache: Deps['cache']): Promise<boolean> {
  const key = `https://replay.invalid/bundle/${sig}/${index}`;
  if (await cache.match(key)) return false;
  await cache.put(key, new Response('1', { headers: { 'Cache-Control': `max-age=${TOKEN_TTL_S}` } }));
  return true;
}

// The timer only covers the wait for response headers; the body is bounded separately by truncateAt.
async function fetchHeaders(url: string, init: RequestInit, fetchFn: typeof fetch): Promise<Response> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('timeout'));
    }, PROBE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([
      fetchFn(url, { ...init, redirect: 'manual', headers: { 'user-agent': USER_AGENT }, signal: controller.signal }),
      timeout,
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

function truncateAt(limit: number, timeoutMs: number): TransformStream<Uint8Array, Uint8Array> {
  let sent = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  // terminate() closes the readable side and errors the writable side, so pipeThrough cancels the upstream body.
  return new TransformStream<Uint8Array, Uint8Array>({
    start(controller) {
      timer = setTimeout(() => {
        try {
          controller.terminate();
        } catch {
          // Already closed by the client or by the size limit.
        }
      }, timeoutMs);
    },
    transform(chunk, controller) {
      const piece = chunk.subarray(0, limit - sent);
      sent += piece.length;
      if (piece.length) controller.enqueue(piece);
      if (sent >= limit) {
        if (timer !== null) clearTimeout(timer);
        controller.terminate();
      }
    },
    flush() {
      if (timer !== null) clearTimeout(timer);
    },
  });
}

async function hasSourceMap(url: URL, fetchFn: typeof fetch): Promise<boolean> {
  if (!/\.m?js$/.test(url.pathname)) return false;
  try {
    const res = await fetchHeaders(`${url.origin}${url.pathname}.map`, { method: 'HEAD' }, fetchFn);
    // A catch-all page answering 200 for every path is not a source map.
    return res.status === 200 && !(res.headers.get('content-type') ?? '').includes('text/html');
  } catch {
    return false;
  }
}

export async function handleBundle(req: Request, env: Env, deps: Deps): Promise<Response> {
  try {
    const body = await readJsonObject(req);
    if (typeof body?.token !== 'string') return fail(401, 'token');

    const verified = await verifyToken(body.token, env.TOKEN_SECRET, clientIp(req), Math.floor(deps.now() / 1000));
    if (!verified.ok) return fail(401, verified.error);

    const { claims, sig } = verified;
    const index = allowedPath(body.url, claims);
    if (index < 0) return fail(400, 'url');
    if (!(await claimPath(sig, index, deps.cache))) return fail(409, 'replay');
    // Built from the signed path, never from the client's string.
    const target = new URL(`https://${claims.host}${claims.paths[index]}`);

    const mapCheck = hasSourceMap(target, deps.fetch);
    let upstream: Response;
    try {
      upstream = await fetchHeaders(target.href, {}, deps.fetch);
    } catch {
      return fail(502, 'unreachable');
    }
    if (upstream.status !== 200 || !upstream.body) {
      await upstream.body?.cancel().catch(() => {});
      return fail(502, 'unreachable');
    }
    const stream = upstream.body.pipeThrough(truncateAt(BUNDLE_LIMIT, BUNDLE_BODY_TIMEOUT_MS));

    return new Response(stream, {
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
        'x-gudbot-map': (await mapCheck) ? 'present' : 'absent',
      },
    });
  } catch {
    return fail(502, 'unreachable');
  }
}
