import { checkNext } from '../engine/osv';
import { verifyToken } from '../engine/token';
import { logFails } from '../engine/usage';
import { TOKEN_TTL_S } from '../shared/config';
import type { Env } from '../shared/types';
import { VERSION } from '../shared/versions';
import { clientIp, fail, json, readJsonObject, type Deps } from './http';

function validPackages(input: unknown): { next: string } | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const fields = input as Record<string, unknown>;
  if (Object.keys(fields).some(key => key !== 'next')) return null;
  return typeof fields.next === 'string' && VERSION.test(fields.next) ? { next: fields.next } : null;
}

export async function handleVersions(req: Request, env: Env, deps: Deps): Promise<Response> {
  try {
    const body = await readJsonObject(req);
    if (typeof body?.token !== 'string') return fail(401, 'token');

    const verified = await verifyToken(body.token, env.TOKEN_SECRET, clientIp(req), Math.floor(deps.now() / 1000));
    if (!verified.ok) return fail(401, verified.error);

    const packages = validPackages(body.packages);
    if (!packages) return fail(400, 'packages');

    const replayKey = `https://replay.invalid/versions/${verified.sig}`;
    if (await deps.cache.match(replayKey)) return fail(409, 'replay');
    await deps.cache.put(replayKey, new Response('1', { headers: { 'Cache-Control': `max-age=${TOKEN_TTL_S}` } }));

    const results = [await checkNext(packages.next, deps)];
    await logFails(env, verified.claims.ip, verified.claims.host, results);
    return json({ results });
  } catch {
    return fail(502, 'unreachable');
  }
}
