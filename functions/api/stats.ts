import { handleStats } from '../../src/api/stats';
import type { Env } from '../../src/shared/types';

export const onRequestGet: PagesFunction<Env> = ({ request, env }) => handleStats(request, env, { fetch, now: Date.now, cache: caches.default });
