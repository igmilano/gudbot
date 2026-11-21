import { BODY_LIMIT } from '../shared/config';
import type { Check, CheckResult } from '../shared/types';
import type { Fetched } from './fetcher';
import { looksLikeHtml } from './html';
import { parseRobotsAi } from './robots';

const DENIED_STATUSES = [401, 403, 429];

type Unknown = Pick<CheckResult, 'status' | 'reason'>;

function unreadable(status: number): Unknown | undefined {
  if (DENIED_STATUSES.includes(status) || status >= 500) return { status: 'unknown', reason: 'blocked' };
  if (status >= 300 && status < 400) return { status: 'unknown', reason: 'ambiguous' };
  return undefined;
}

function robotsEvidence(got: Fetched): string {
  if (got.status !== 200 || got.body.trim() === '' || looksLikeHtml(got)) return 'no_robots';
  const { blocked, mentioned } = parseRobotsAi(got.body, got.body.length >= BODY_LIMIT);
  if (blocked.length > 0) return 'blocks:' + blocked.join(',');
  return mentioned.length > 0 ? 'allows_all' : 'no_rules';
}

function llmsEvidence(got: Fetched): string {
  return got.status === 200 && got.body.trim() !== '' && !looksLikeHtml(got) ? 'present' : 'absent';
}

function sitemapEvidence(got: Fetched): string {
  return got.status === 200 && (got.body.includes('<urlset') || got.body.includes('<sitemapindex')) ? 'present' : 'absent';
}

const FILE_EVIDENCE: Record<string, (got: Fetched) => string> = {
  'ai-robots': robotsEvidence,
  'ai-llms-txt': llmsEvidence,
  'ai-sitemap': sitemapEvidence,
};

function crawlerResult(got: Fetched, homeStatus: number): Unknown | { status: 'info'; evidence: string } {
  if (homeStatus !== 200) return { status: 'unknown', reason: 'ambiguous' };
  if (DENIED_STATUSES.includes(got.status)) return { status: 'info', evidence: 'blocked' };
  if (got.status >= 500) return { status: 'unknown', reason: 'blocked' };
  return { status: 'info', evidence: 'allowed' };
}

export function evaluateAi(check: Check, got: Fetched, ctx: { homeStatus: number }): CheckResult {
  const id = check.id;
  if (id.startsWith('ai-ua-')) return { id, ...crawlerResult(got, ctx.homeStatus) };
  const evidence = FILE_EVIDENCE[id];
  if (!evidence) return { id, status: 'unknown', reason: 'ambiguous' };
  return { id, ...(unreadable(got.status) ?? { status: 'info', evidence: evidence(got) }) };
}
