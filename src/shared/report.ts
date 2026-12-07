import { AI_CODES } from '../catalog/ai';
import { CATALOG, getCheck } from '../catalog/index';
import { AI_BOTS } from '../engine/robots';
import type { CheckResult, Severity, Status } from './types';
import { isVersionEvidence } from './versions';

// Worst first: when several results share a check id, the shared report keeps the worst one.
const STATUSES: Status[] = ['fail', 'unknown', 'pass', 'info'];
const REASONS = new Set(['timeout', 'blocked', 'ambiguous']);
const RESULT_KEYS = new Set(['id', 'status', 'reason', 'evidence', 'severity']);
const SEVERITIES = new Set<string>(['critical', 'high', 'medium', 'low', 'info'] satisfies Severity[]);
const BOTS = new Set<string>(AI_BOTS);
const BLOCKS = 'blocks:';
export const MAX_SKIPPED_BUNDLES = 999;

export interface ShareRequest { results: CheckResult[]; skippedBundles: number }

function isVersionCheck(id: string): boolean {
  return getCheck(id)?.probe.kind === 'version';
}

// AI checks report fixed codes and version checks a strict version format; every other evidence line and subject is
// text read from the scanned site, which a shared link must not be able to publish under this domain.
function isCodedEvidence(id: string, evidence: string): boolean {
  if (isVersionCheck(id)) return isVersionEvidence(evidence);
  if (getCheck(id)?.section !== 'ai') return false;
  if (AI_CODES.has(evidence)) return true;
  if (!evidence.startsWith(BLOCKS)) return false;
  const bots = evidence.slice(BLOCKS.length).split(',');
  return bots.every(bot => BOTS.has(bot)) && new Set(bots).size === bots.length;
}

/** The part of a report a link can carry: catalog ids, statuses and coded evidence, one result per check. */
export function shareableResults(results: CheckResult[]): CheckResult[] {
  const byId = new Map<string, CheckResult>();
  for (const { id, status, reason, evidence, severity } of results) {
    if (!getCheck(id)) continue;
    const seen = byId.get(id);
    if (seen && STATUSES.indexOf(seen.status) <= STATUSES.indexOf(status)) continue;
    byId.set(id, {
      id,
      status,
      ...(reason !== undefined && { reason }),
      ...(evidence !== undefined && isCodedEvidence(id, evidence) && { evidence }),
      ...(severity !== undefined && isVersionCheck(id) && { severity }),
    });
  }
  return [...byId.values()];
}

function parseResult(input: unknown, seen: Set<string>): CheckResult | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const fields = input as Record<string, unknown>;
  if (Object.keys(fields).some(key => !RESULT_KEYS.has(key))) return null;
  const { id, status, reason, evidence, severity } = fields;
  if (typeof id !== 'string' || !getCheck(id) || seen.has(id)) return null;
  if (!STATUSES.includes(status as Status)) return null;
  if (reason !== undefined && !REASONS.has(reason as string)) return null;
  if (evidence !== undefined && (typeof evidence !== 'string' || !isCodedEvidence(id, evidence))) return null;
  if (severity !== undefined && (!isVersionCheck(id) || !SEVERITIES.has(severity as string))) return null;
  seen.add(id);
  return {
    id,
    status: status as Status,
    ...(reason !== undefined && { reason: reason as CheckResult['reason'] }),
    ...(evidence !== undefined && { evidence }),
    ...(severity !== undefined && { severity: severity as Severity }),
  };
}

/** Accepts exactly what `shareableResults` produces, and nothing else. */
export function parseShareRequest(body: Record<string, unknown>): ShareRequest | null {
  const { results, skippedBundles } = body;
  if (!Number.isInteger(skippedBundles) || (skippedBundles as number) < 0 || (skippedBundles as number) > MAX_SKIPPED_BUNDLES) return null;
  if (!Array.isArray(results) || results.length > CATALOG.length) return null;
  const seen = new Set<string>();
  const parsed: CheckResult[] = [];
  for (const input of results) {
    const result = parseResult(input, seen);
    if (!result) return null;
    parsed.push(result);
  }
  return { results: parsed, skippedBundles: skippedBundles as number };
}
