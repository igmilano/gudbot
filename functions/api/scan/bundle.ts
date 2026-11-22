import { handleBundle } from '../../../src/api/bundle';
import type { Env } from '../../../src/shared/types';

export const onRequestPost: PagesFunction<Env> = ({ request, env }) => handleBundle(request, env, { fetch, now: Date.now, cache: caches.default });
