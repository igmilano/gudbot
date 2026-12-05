import { planBatches } from '../catalog/index';
import { probeFetch, type Fetched } from '../engine/fetcher';
import { detectStacks, sameHostScripts } from '../engine/fingerprint';
import { normalizeHost, resolvePublic, sameSite, stripWww } from '../engine/guard';
import { admit, type Admission } from '../engine/limits';
import { runHeaderChecks } from '../engine/run';
import { signToken, type ScanClaims } from '../engine/token';
import { logStart } from '../engine/usage';
import { verifyTurnstile } from '../engine/turnstile';
import { HOME_LIMIT, MAX_PATH_LENGTH, TOKEN_TTL_S } from '../shared/config';
import type { Baseline, Env, StartOk } from '../shared/types';
import { clientIp, fail, json, readJsonObject, type Deps } from './http';

type Admitted = Extract<Admission, { ok: true }>;
type HomeOutcome = { ok: true; page: URL; home: Fetched } | { ok: false; response: Response };

const MAX_HOME_HOPS = 3;

function randomHex(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length / 2));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function resolveFailure(error: 'private_host' | 'unreachable'): Response {
  return error === 'private_host' ? fail(403, 'private_host') : fail(502, 'unreachable');
}

function redirectTarget(res: Fetched, from: URL): URL | null {
  if (res.status < 300 || res.status >= 400 || !res.location) return null;
  try {
    const url = new URL(res.location, from);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

async function fetchHome(host: string, fetchFn: typeof fetch): Promise<HomeOutcome> {
  const resolved = new Set([host]);
  let page = new URL(`https://${host}/`);
  for (let hop = 0; ; hop++) {
    const got = await probeFetch(page.href, { limit: HOME_LIMIT }, fetchFn);
    if ('error' in got) return { ok: false, response: fail(502, 'unreachable') };

    const target = redirectTarget(got, page);
    if (!target || hop === MAX_HOME_HOPS) return { ok: true, page, home: got };
    const normalized = normalizeHost(target.hostname);
    if (!normalized.ok || !sameSite(normalized.host, host)) return { ok: false, response: fail(409, 'redirect', { to: target.hostname }) };
    if (!resolved.has(normalized.host)) {
      const check = await resolvePublic(normalized.host, fetchFn);
      if (!check.ok) return { ok: false, response: resolveFailure(check.error) };
      resolved.add(normalized.host);
    }
    // Rebuilt on https without the port so a redirect cannot steer the scanner to another service on the same host.
    page = new URL(`https://${normalized.host}${target.pathname}${target.search}`);
  }
}

function signedPaths(page: URL, bundles: string[]): string[] {
  const paths: string[] = [];
  for (const url of [page.href, ...bundles]) {
    const { pathname, search } = new URL(url);
    const path = pathname + search;
    if (path.length <= MAX_PATH_LENGTH && !paths.includes(path)) paths.push(path);
  }
  return paths;
}

async function scan(host: string, ip: string, admitted: Admitted, env: Env, deps: Deps): Promise<Response> {
  const outcome = await fetchHome(host, deps.fetch);
  if (!outcome.ok) return outcome.response;
  const { home, page } = outcome;
  const scanHost = page.hostname;

  const baseline = await probeFetch(`https://${scanHost}/${randomHex(16)}`, {}, deps.fetch);
  const base: Baseline = 'error' in baseline ? { status: 0, hash: '' } : { status: baseline.status, hash: baseline.hash };

  const { stacks, server } = detectStacks(home);
  const scripts = sameHostScripts(home.body, scanHost, page.href);
  const claims: ScanClaims = {
    host: scanHost, ip, stacks, server, base, homeStatus: home.status, bot: admitted.bot,
    exp: Math.floor(deps.now() / 1000) + TOKEN_TTL_S,
    paths: signedPaths(page, scripts.urls),
  };
  const body: StartOk = {
    token: await signToken(claims, env.TOKEN_SECRET),
    host: scanHost,
    page: page.href,
    stacks,
    server,
    batches: planBatches(stacks, scanHost).length,
    bot: admitted.bot,
    headerResults: runHeaderChecks(stacks, scanHost, home),
    bundles: scripts.urls,
    skippedBundles: scripts.skipped,
    stats: admitted.stats,
  };
  await logStart(env, ip, scanHost, stacks, server, body.headerResults);
  return json(body);
}

export async function handleStart(req: Request, env: Env, deps: Deps): Promise<Response> {
  if (!env.KV || !env.TOKEN_SECRET || !env.TURNSTILE_SECRET) return fail(503, 'unavailable');
  const ip = clientIp(req);
  let host: string;
  try {
    const body = await readJsonObject(req);
    if (typeof body?.host !== 'string') return fail(400, 'invalid_host');
    const normalized = normalizeHost(body.host);
    if (!normalized.ok) return fail(400, 'invalid_host');
    host = normalized.host;

    const turnstile = body.turnstile;
    const human = typeof turnstile === 'string' && turnstile !== ''
      && await verifyTurnstile(turnstile, env.TURNSTILE_SECRET, ip, deps.fetch);
    if (!human) return fail(403, 'captcha');

    const resolved = await resolvePublic(host, deps.fetch);
    if (!resolved.ok) return resolveFailure(resolved.error);
  } catch {
    return fail(400, 'invalid_host');
  }

  // Apex and www share one cooldown because a scan of either may end up on the other after a redirect.
  const admission = await admit(env.KV, ip, stripWww(host), deps.now(), env.DAILY_HEAD_START);
  if (!admission.ok) {
    const status = admission.error === 'unavailable' ? 503 : 429;
    return fail(status, admission.error, { retryAfterS: admission.retryAfterS });
  }

  try {
    return await scan(host, ip, admission, env, deps);
  } catch {
    return fail(502, 'unreachable');
  }
}
