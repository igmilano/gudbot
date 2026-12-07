import { PROBE_TIMEOUT_MS, USER_AGENT } from '../shared/config';
import type { CheckResult, Severity } from '../shared/types';
import { compareVersions, MAX_ADVISORY_IDS } from '../shared/versions';

export const OSV_URL = 'https://api.osv.dev/v1/query';
const CACHE_S = 86400;
const CHECK_ID = 'next-cve';
const SEVERITIES: Record<string, Severity> = { CRITICAL: 'critical', HIGH: 'high', MODERATE: 'medium', LOW: 'low' };
const ORDER: Severity[] = ['critical', 'high', 'medium', 'low'];

interface OsvEvent { introduced?: string; fixed?: string }
interface OsvVuln {
  id: string;
  database_specific?: { severity?: string };
  affected?: { package?: { name?: string; ecosystem?: string }; ranges?: { type?: string; events?: OsvEvent[] }[] }[];
}

/** The first release that fixes `vuln` for `version`, or null when the range it falls in has no fix yet. */
function fixedFor(vuln: OsvVuln, version: string): string | null {
  let best: string | null = null;
  for (const affected of vuln.affected ?? []) {
    if (affected.package?.name !== 'next' || affected.package.ecosystem !== 'npm') continue;
    for (const range of affected.ranges ?? []) {
      if (range.type !== 'SEMVER' && range.type !== 'ECOSYSTEM') continue;
      let introduced: string | undefined;
      for (const event of range.events ?? []) {
        if (event.introduced !== undefined) introduced = event.introduced;
        if (event.fixed === undefined || introduced === undefined) continue;
        if (compareVersions(version, introduced) >= 0 && compareVersions(version, event.fixed) < 0) {
          if (best === null || compareVersions(event.fixed, best) < 0) best = event.fixed;
        }
        introduced = undefined;
      }
    }
  }
  return best;
}

export function nextResult(version: string, vulns: OsvVuln[]): CheckResult {
  if (vulns.length === 0) return { id: CHECK_ID, status: 'pass' };
  const severity = vulns
    .map(v => SEVERITIES[v.database_specific?.severity ?? ''] ?? 'medium')
    .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0];
  const fixes = vulns.map(v => fixedFor(v, version));
  const safe = fixes.includes(null) ? null : (fixes as string[]).sort(compareVersions).at(-1)!;
  const ids = vulns.map(v => v.id).sort();
  const shown = ids.slice(0, MAX_ADVISORY_IDS).join(', ');
  const more = ids.length > MAX_ADVISORY_IDS ? ` +${ids.length - MAX_ADVISORY_IDS}` : '';
  return { id: CHECK_ID, status: 'fail', severity, evidence: `${version}${safe ? ` → ${safe}` : ''} · ${shown}${more}` };
}

async function query(version: string, fetchFn: typeof fetch): Promise<OsvVuln[]> {
  const res = await fetchFn(OSV_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': USER_AGENT },
    body: JSON.stringify({ package: { name: 'next', ecosystem: 'npm' }, version }),
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`osv ${res.status}`);
  const body = (await res.json()) as { vulns?: OsvVuln[] };
  return (body.vulns ?? []).filter(v => typeof v?.id === 'string');
}

/** Looks the version up in OSV, one query per version a day across all scans. */
interface OsvDeps {
  fetch: typeof fetch;
  cache: { match(k: string): Promise<Response | undefined>; put(k: string, r: Response): Promise<void> };
}

export async function checkNext(version: string, deps: OsvDeps): Promise<CheckResult> {
  const key = `https://osv.invalid/npm/next/${encodeURIComponent(version)}`;
  try {
    const cached = await deps.cache.match(key);
    if (cached) return (await cached.json()) as CheckResult;
  } catch {}
  let result: CheckResult;
  try {
    result = nextResult(version, await query(version, deps.fetch));
  } catch {
    return { id: CHECK_ID, status: 'unknown', reason: 'timeout' };
  }
  try {
    await deps.cache.put(key, Response.json(result, { headers: { 'Cache-Control': `max-age=${CACHE_S}` } }));
  } catch {}
  return result;
}
