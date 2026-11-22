import { handleStart } from '../../../src/api/start';
import type { Env } from '../../../src/shared/types';

export const onRequestPost: PagesFunction<Env> = ({ request, env }) => handleStart(request, env, { fetch, now: Date.now, cache: caches.default });
