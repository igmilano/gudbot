import { toBase64Url, verifyToken } from '../engine/token';
import { REPORT_TTL_S, SHARE_WINDOW_S, TOKEN_TTL_S } from '../shared/config';
import { REPORT_ID, REPORT_PREFIX } from '../shared/keys';
import { parseShareRequest } from '../shared/report';
import type { Env, StoredReport } from '../shared/types';
import { clientIp, fail, json, readJsonObject, type Deps } from './http';

const PRIVATE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' };

export function newReportId(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
}

/**
 * Stores the report of a scan whose token is at most SHARE_WINDOW_S past expiry. Host, stacks, server and bot come
 * from the signed token; only the results are the client's, and those are limited to catalog ids and codes.
 */
export async function handleShareReport(req: Request, env: Env, deps: Deps): Promise<Response> {
  if (!env.KV || !env.TOKEN_SECRET) return fail(503, 'unavailable');
  try {
    const body = await readJsonObject(req);
    if (typeof body?.token !== 'string') return fail(401, 'token');

    const nowS = Math.floor(deps.now() / 1000);
    const verified = await verifyToken(body.token, env.TOKEN_SECRET, clientIp(req), nowS, SHARE_WINDOW_S);
    if (!verified.ok) return fail(401, verified.error);

    const shared = parseShareRequest(body);
    if (!shared) return fail(400, 'report');

    // One stored report per scan: a repeated share answers with the id it already got, without another KV write.
    const replayKey = `https://replay.invalid/report/${verified.sig}`;
    const previous = await deps.cache.match(replayKey);
    if (previous) return json({ id: await previous.text() }, 200, PRIVATE);

    const { claims } = verified;
    const report: StoredReport = {
      host: claims.host, stacks: claims.stacks, server: claims.server, bot: claims.bot, ...shared,
      createdAt: new Date((claims.exp - TOKEN_TTL_S) * 1000).toISOString(),
    };
    const id = newReportId();
    try {
      await env.KV.put(REPORT_PREFIX + id, JSON.stringify(report), { expirationTtl: REPORT_TTL_S });
    } catch {
      return fail(503, 'unavailable');
    }
    await deps.cache.put(replayKey, new Response(id, { headers: { 'Cache-Control': `max-age=${TOKEN_TTL_S + SHARE_WINDOW_S}` } }));
    return json({ id }, 200, PRIVATE);
  } catch {
    return fail(503, 'unavailable');
  }
}

export async function handleReadReport(req: Request, env: Env): Promise<Response> {
  const id = new URL(req.url).pathname.split('/').pop() ?? '';
  if (!REPORT_ID.test(id)) return json({ error: 'not_found' }, 404, PRIVATE);
  try {
    const stored = await env.KV.get(REPORT_PREFIX + id);
    if (stored === null) return json({ error: 'not_found' }, 404, PRIVATE);
    return new Response(stored, { headers: { 'Content-Type': 'application/json', ...PRIVATE } });
  } catch {
    return json({ error: 'unavailable' }, 503, PRIVATE);
  }
}
