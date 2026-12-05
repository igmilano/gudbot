import { planBatches } from '../catalog/index';
import { runBatch } from '../engine/run';
import { verifyToken } from '../engine/token';
import { logFails } from '../engine/usage';
import { TOKEN_TTL_S } from '../shared/config';
import type { Env } from '../shared/types';
import { clientIp, fail, json, readJsonObject, type Deps } from './http';

export async function handleBatch(req: Request, env: Env, deps: Deps): Promise<Response> {
  try {
    const body = await readJsonObject(req);
    if (typeof body?.token !== 'string') return fail(401, 'token');

    const verified = await verifyToken(body.token, env.TOKEN_SECRET, clientIp(req), Math.floor(deps.now() / 1000));
    if (!verified.ok) return fail(401, verified.error);
    const { claims, sig } = verified;

    const batches = planBatches(claims.stacks, claims.host);
    const index = body.index;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= batches.length) return fail(400, 'index');

    const replayKey = `https://replay.invalid/${sig}/${index}`;
    if (await deps.cache.match(replayKey)) return fail(409, 'replay');
    await deps.cache.put(replayKey, new Response('1', { headers: { 'Cache-Control': `max-age=${TOKEN_TTL_S}` } }));

    const results = await runBatch(
      batches[index],
      { origin: `https://${claims.host}`, host: claims.host, base: claims.base, homeStatus: claims.homeStatus },
      deps.fetch,
    );
    await logFails(env, claims.ip, claims.host, results);
    return json({ results });
  } catch {
    return fail(502, 'unreachable');
  }
}
