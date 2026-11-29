import type { Baseline, Check, CheckResult, HeaderMatch, Match } from '../shared/types';
import { evaluateAi } from './ai';
import type { Fetched, ProbeError } from './fetcher';
import { looksLikeHtml } from './html';

export const BLOCKED_STATUSES = [401, 403, 429, 503];

// Rate limits and outages say nothing about the path asked for, whatever the baseline was.
export function isUnreadable(status: number): boolean {
  return status === 429 || status >= 500;
}
const EVIDENCE_MAX = 80;
const MASK = '••••';

export function maskEvidence(text: string): string {
  const line = text.split(/\r?\n|\r/, 1)[0];
  const sep = line.search(/[=:]/);
  const masked = sep === -1 ? line : line.slice(0, sep + 1) + MASK;
  return masked.slice(0, EVIDENCE_MAX);
}

type Outcome = { matched: false } | { matched: true; evidence?: string };

function headerValues(headers: Headers, name: string): string[] {
  // Joined Set-Cookie values cannot be split safely (Expires contains commas), so each cookie is read on its own.
  if (name.toLowerCase() === 'set-cookie') return headers.getSetCookie();
  const value = headers.get(name);
  return value === null ? [] : [value];
}

const META_TAG = /<meta\b[^>]*>/gi;
const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag)?.slice(1).find(v => v !== undefined);

function metaValues(body: string, name: string): string[] {
  return [...body.matchAll(META_TAG)]
    .map(([tag]) => tag)
    .filter(tag => attribute(tag, 'http-equiv')?.toLowerCase() === name.toLowerCase())
    .map(tag => attribute(tag, 'content') ?? '');
}

function matchHeader(header: HeaderMatch, got: Fetched): Outcome {
  const values = [...headerValues(got.headers, header.name), ...(header.meta ? metaValues(got.body, header.name) : [])];
  if (values.length === 0) return { matched: false };
  if (!header.regex) return { matched: true };
  const regex = new RegExp(header.regex, 'i');
  for (const value of values) {
    const found = regex.exec(value);
    if (found) return { matched: true, evidence: found[0].slice(0, EVIDENCE_MAX) };
  }
  return { matched: false };
}

function applyMatcher(match: Match, got: Fetched, statuses: number[] | undefined): Outcome {
  if (statuses && !statuses.includes(got.status)) return { matched: false };
  if (match.notHtml && looksLikeHtml(got)) return { matched: false };

  let headerEvidence: string | undefined;
  for (const header of match.header === undefined ? [] : [match.header].flat()) {
    const outcome = matchHeader(header, got);
    if (!outcome.matched) return { matched: false };
    headerEvidence ??= outcome.evidence;
  }
  if (match.anyHeader) {
    const held = match.anyHeader.map(header => matchHeader(header, got)).find(outcome => outcome.matched);
    if (!held?.matched) return { matched: false };
    headerEvidence ??= held.evidence;
  }

  if (match.bodyRegex) {
    const found = new RegExp(match.bodyRegex, 'm').exec(got.body);
    if (!found) return { matched: false };
    if (match.evidenceGroup) return { matched: true, evidence: found[1]?.slice(0, EVIDENCE_MAX) };
    const start = found.index + (/^[\r\n]*/.exec(found[0])?.[0].length ?? 0);
    const lineStart = start === 0 ? 0 : got.body.lastIndexOf('\n', start - 1) + 1;
    return { matched: true, evidence: maskEvidence(got.body.slice(lineStart)) };
  }

  return { matched: true, evidence: headerEvidence };
}

export function evaluate(check: Check, got: Fetched | ProbeError, ctx: { base: Baseline; homeStatus: number }): CheckResult {
  const id = check.id;
  if ('error' in got) {
    return { id, status: 'unknown', reason: got.error === 'timeout' ? 'timeout' : 'ambiguous' };
  }
  if (check.section === 'ai') return evaluateAi(check, got, ctx);
  const match = check.match;
  if (!match) return { id, status: 'unknown', reason: 'ambiguous' };

  let outcome: Outcome;
  if (check.probe.kind === 'http') {
    // Challenge pages embed per-request tokens, so blocking is judged by status alone, never by body hash.
    const sameBlockedStatus = BLOCKED_STATUSES.includes(ctx.base.status) && got.status === ctx.base.status;
    if (isUnreadable(got.status) || sameBlockedStatus) return { id, status: 'unknown', reason: 'blocked' };
    // A catch-all page can echo the baseline body yet still carry the headers under test.
    const headerOnly = (match.header !== undefined || match.anyHeader !== undefined) && !match.bodyRegex;
    const equalsBase = !headerOnly && got.status === ctx.base.status && got.hash === ctx.base.hash;
    outcome = equalsBase ? { matched: false } : applyMatcher(match, got, match.status ?? [200]);
  } else {
    outcome = applyMatcher(match, got, match.status);
  }

  if (match.failWhen === 'no-match') return { id, status: outcome.matched ? 'pass' : 'fail' };
  if (!outcome.matched) return { id, status: 'pass' };
  if (match.noEvidence || outcome.evidence === undefined) return { id, status: 'fail' };
  return { id, status: 'fail', evidence: outcome.evidence };
}
