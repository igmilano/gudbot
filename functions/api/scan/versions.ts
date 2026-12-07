import { handleVersions } from '../../../src/api/versions';
import type { Env } from '../../../src/shared/types';

export const onRequestPost: PagesFunction<Env> = ({ request, env }) => handleVersions(request, env, { fetch, now: Date.now, cache: caches.default });
