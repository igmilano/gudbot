import { handleReadReport } from '../../../src/api/report';
import type { Env } from '../../../src/shared/types';

export const onRequestGet: PagesFunction<Env> = ({ request, env }) => handleReadReport(request, env);
