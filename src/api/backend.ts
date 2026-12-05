import { probeBackends, validateBackends } from '../engine/backend';
import { verifyToken } from '../engine/token';
import { logFails } from '../engine/usage';
import { TOKEN_TTL_S } from '../shared/config';
import type { Env } from '../shared/types';
import { clientIp, fail, json, readJsonObject, type Deps } from './http';

export async function handleBackend(req: Request, env: Env, deps: Deps): Promise<Response> {
  try {
    const body = await readJsonObject(req);
    if (typeof body?.token !== 'string') return fail(401, 'token');

    const verified = await verifyToken(body.token, env.TOKEN_SECRET, clientIp(req), Math.floor(deps.now() / 1000));
    if (!verified.ok) return fail(401, verified.error);

    const backends = validateBackends(body.backends);
    if (!backends.ok) return fail(400, 'backends');

    const replayKey = `https://replay.invalid/backend/${verified.sig}`;
    if (await deps.cache.match(replayKey)) return fail(409, 'replay');
    await deps.cache.put(replayKey, new Response('1', { headers: { 'Cache-Control': `max-age=${TOKEN_TTL_S}` } }));

    const results = await probeBackends(backends.value, deps.fetch);
    await logFails(env, verified.claims.ip, verified.claims.host, results);
    return json({ results });
  } catch {
    return fail(502, 'unreachable');
  }
}
