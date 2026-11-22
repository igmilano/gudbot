import { handleShareReport } from '../../../src/api/report';
import type { Env } from '../../../src/shared/types';

export const onRequestPost: PagesFunction<Env> = ({ request, env }) => handleShareReport(request, env, { fetch, now: Date.now, cache: caches.default });
