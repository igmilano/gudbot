import { handleBatch } from '../../../src/api/batch';
import type { Env } from '../../../src/shared/types';

export const onRequestPost: PagesFunction<Env> = ({ request, env }) => handleBatch(request, env, { fetch, now: Date.now, cache: caches.default });
