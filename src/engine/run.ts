import { getCheck, headerChecks } from '../catalog/index';
import type { Baseline, Check, CheckResult, Probe, StackId } from '../shared/types';
import { runDnsCheck } from './dns';
import { limiter, MAX_IN_FLIGHT, probeFetch, type Fetched } from './fetcher';
import { looksLikeHtml } from './html';
import { BLOCKED_STATUSES, evaluate, isUnreadable } from './match';

export interface RunCtx { origin: string; host: string; base: Baseline; homeStatus: number }

type HttpProbe = Extract<Probe, { kind: 'http' }>;

function probeUrl(origin: string, probe: HttpProbe): string {
  const url = new URL(origin);
  if (probe.scheme === 'http') url.protocol = 'http:';
  return url.origin + probe.path + (probe.query ? '?' + probe.query : '');
}

async function runCheck(check: Check, ctx: RunCtx, fetchFn: typeof fetch): Promise<CheckResult> {
  const probe = check.probe;
  if (probe.kind === 'dns') return runDnsCheck(check, ctx.host, fetchFn);
  if (probe.kind !== 'http') return { id: check.id, status: 'unknown', reason: 'ambiguous' };
  const got = await probeFetch(
    probeUrl(ctx.origin, probe),
    { headers: probe.headers, userAgent: probe.userAgent },
    fetchFn,
  );
  return evaluate(check, got, ctx);
}

export function runBatch(ids: string[], ctx: RunCtx, fetchFn: typeof fetch): Promise<CheckResult[]> {
  // Each check takes a slot before its first request, so its timeout never runs while it waits in the queue.
  const limit = limiter(MAX_IN_FLIGHT);
  return Promise.all(ids.map(async (id): Promise<CheckResult> => {
    const check = getCheck(id);
    if (!check) return { id, status: 'unknown', reason: 'ambiguous' };
    try {
      return await limit(() => runCheck(check, ctx, fetchFn));
    } catch {
      return { id, status: 'unknown', reason: 'ambiguous' };
    }
  }));
}

export function runHeaderChecks(stacks: StackId[], host: string, home: Fetched): CheckResult[] {
  const checks = headerChecks(stacks, host);
  // A blocked or failing home is a WAF, challenge or error page, whose headers say nothing about the site.
  if (BLOCKED_STATUSES.includes(home.status) || isUnreadable(home.status)) {
    return checks.map(check => ({ id: check.id, status: 'unknown', reason: 'blocked' }));
  }
  // Still a redirect after the hops fetchHome follows, or some other error: not the page visitors get.
  if (home.status < 200 || home.status >= 300) return checks.map(check => ({ id: check.id, status: 'unknown', reason: 'ambiguous' }));
  const ctx = { base: { status: 0, hash: '' }, homeStatus: home.status };
  const html = looksLikeHtml(home);
  return checks
    .filter(check => html || !(check.probe.kind === 'header' && check.probe.htmlOnly))
    .map(check => evaluate(check, home, ctx));
}
