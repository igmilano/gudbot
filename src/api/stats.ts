import { readStats } from '../engine/limits';
import type { Env } from '../shared/types';
import { fail, json, type Deps } from './http';

export async function handleStats(_req: Request, env: Env, deps: Deps): Promise<Response> {
  try {
    return json(await readStats(env.KV, deps.now(), env.DAILY_HEAD_START), 200, { 'Cache-Control': 'max-age=30' });
  } catch {
    return fail(503, 'unavailable');
  }
}
