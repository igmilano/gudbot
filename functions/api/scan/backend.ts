import { handleBackend } from '../../../src/api/backend';
import type { Env } from '../../../src/shared/types';

export const onRequestPost: PagesFunction<Env> = ({ request, env }) => handleBackend(request, env, { fetch, now: Date.now, cache: caches.default });
