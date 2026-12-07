import { CATALOG, planBatches } from '../catalog/index';
import { MAX_BACKEND_NAMES, MAX_BUNDLES, TOKEN_TTL_S } from '../shared/config';
import type { Backends, CheckResult, ServerId, StackId, StartOk, Stats } from '../shared/types';
import type { Api, ApiError } from './api';
import { findBackends, findNextVersion, findSecrets } from './secrets';

export type ScanEvent =
  | { type: 'started'; token: string; host: string; stacks: StackId[]; server: ServerId; batches: number; bot: number; headerResults: CheckResult[]; stats: Stats }
  | { type: 'batch'; index: number; results: CheckResult[] }
  | { type: 'results'; results: CheckResult[] }
  | { type: 'done'; skippedBundles: number }
  | { type: 'error'; error: string; to?: string; retryAfterS?: number }
  | { type: 'expired' };

type Emit = (e: ScanEvent) => void;
interface Text { url: string; text: string; hasMap: boolean }

const BUNDLE_CHECK_IDS = CATALOG.filter(c => c.probe.kind === 'bundle').map(c => c.id);
const SCRIPT_SECRET_IDS = new Set(BUNDLE_CHECK_IDS.filter(id => id.startsWith('secret-')));
// Failures where the batch may simply not have run; anything else (replay, token, ip) means the scan is broken.
const RETRYABLE = new Set(['network', 'unexpected', 'unreachable']);
const TIMED_OUT: ApiError = { error: 'expired' };

function isError(value: object): value is ApiError {
  return 'error' in value;
}

function emitError(error: ApiError, on: Emit): void {
  if (error.error === 'expired') {
    on({ type: 'expired' });
    return;
  }
  on({
    type: 'error',
    error: error.error,
    ...(error.to !== undefined && { to: error.to }),
    ...(error.retryAfterS !== undefined && { retryAfterS: error.retryAfterS }),
  });
}

// The token dies after TOKEN_TTL_S, so no call is awaited past that point; a late answer is ignored.
function deadline(ms: number): { within: <T>(call: Promise<T>) => Promise<T | ApiError>; clear: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<ApiError>(resolve => { timer = setTimeout(() => resolve(TIMED_OUT), ms); });
  return { within: call => Promise.race([call, expired]), clear: () => clearTimeout(timer) };
}

type Within = <T>(call: Promise<T>) => Promise<T | ApiError>;

// A retry answered with `replay` means the first attempt did reach the server; only its answer was lost.
async function runBatch(api: Api, within: Within, token: string, index: number, ids: string[]): Promise<CheckResult[] | ApiError> {
  const first = await within(api.runBatchCall(token, index));
  if (!isError(first)) return first.results;
  if (!RETRYABLE.has(first.error)) return first;
  const retry = await within(api.runBatchCall(token, index));
  if (!isError(retry)) return retry.results;
  if (!RETRYABLE.has(retry.error) && retry.error !== 'replay') return retry;
  return ids.map(id => ({ id, status: 'unknown', reason: 'timeout' }));
}

// The bundle endpoint only accepts https URLs on exactly the scanned host, without an explicit port.
function onScannedHost(url: string, host: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.port === '' && parsed.hostname === host;
  } catch {
    return false;
  }
}

function isScript(url: string): boolean {
  return /\.m?js$/.test(new URL(url).pathname);
}

async function fetchTexts(api: Api, within: Within, start: StartOk): Promise<{ texts: Text[]; skipped: number; expired: boolean }> {
  const page = start.page;
  const urls = [page];
  let skipped = 0;
  for (const url of start.bundles) {
    if (urls.length > MAX_BUNDLES || !onScannedHost(url, start.host)) skipped++;
    else urls.push(url);
  }
  const answers = await Promise.all(urls.map(url => within(api.fetchBundle(start.token, url))));
  const texts: Text[] = [];
  let expired = false;
  for (const [i, answer] of answers.entries()) {
    if (!isError(answer)) {
      texts.push({ url: urls[i], ...answer });
      continue;
    }
    if (answer.error === 'expired') expired = true;
    if (urls[i] !== page) skipped++;
  }
  return { texts, skipped, expired };
}

function bundleResults(texts: Text[], listedScripts: boolean): CheckResult[] {
  const found = new Map<string, string>();
  for (const { text } of texts) {
    for (const { id, evidence } of findSecrets(text)) if (!found.has(id)) found.set(id, evidence);
  }
  const mapped = texts.find(t => t.hasMap);
  const sawScript = texts.some(t => isScript(t.url));
  return BUNDLE_CHECK_IDS.map((id): CheckResult => {
    if (id === 'sourcemap') {
      if (mapped) return { id, status: 'fail', evidence: `${new URL(mapped.url).pathname}.map` };
      return sawScript ? { id, status: 'pass' } : { id, status: 'unknown', reason: 'ambiguous' };
    }
    const evidence = found.get(id);
    if (evidence !== undefined) return { id, status: 'fail', evidence };
    if (texts.length === 0) return { id, status: 'unknown' };
    // Single-page apps keep their keys in the bundles, so the page HTML alone cannot clear them.
    if (SCRIPT_SECRET_IDS.has(id) && listedScripts && !sawScript) return { id, status: 'unknown', reason: 'ambiguous' };
    return { id, status: 'pass' };
  });
}

function unverifiedBackends(backends: Backends): CheckResult[] {
  const unknown = (id: string, subject?: string): CheckResult =>
    ({ id, ...(subject !== undefined && { subject }), status: 'unknown', reason: 'timeout' });
  const results: CheckResult[] = [];
  const { supabase, firebase } = backends;
  if (supabase) {
    results.push(...supabase.tables.map(table => unknown('supabase-table-readable', table)));
    results.push(unknown('supabase-bucket-list'), unknown('supabase-signup-open'));
  }
  if (firebase) {
    if (firebase.databaseURL) results.push(unknown('firebase-rtdb-open'));
    results.push(...firebase.collections.map(collection => unknown('firebase-firestore-readable', collection)));
    if (firebase.storageBucket) results.push(unknown('firebase-storage-list'));
  }
  return results;
}

function timedOut(ids: string[]): CheckResult[] {
  return ids.map(id => ({ id, status: 'unknown', reason: 'timeout' }));
}

function addNames(into: string[], names: string[]): void {
  for (const name of names) {
    if (into.length >= MAX_BACKEND_NAMES) return;
    if (!into.includes(name)) into.push(name);
  }
}

// The backend endpoint takes a single payload, so later texts only add names to the first project found.
function mergeBackends(texts: Text[]): Backends {
  const merged: Backends = {};
  for (const { text } of texts) {
    const { supabase, firebase } = findBackends(text);
    if (supabase) {
      if (!merged.supabase) merged.supabase = { url: supabase.url, key: supabase.key, tables: [] };
      if (merged.supabase.url === supabase.url) addNames(merged.supabase.tables, supabase.tables);
    }
    if (firebase) {
      if (!merged.firebase) merged.firebase = { projectId: firebase.projectId, apiKey: firebase.apiKey, collections: [] };
      const target = merged.firebase;
      if (target.projectId !== firebase.projectId) continue;
      if (!target.databaseURL && firebase.databaseURL) target.databaseURL = firebase.databaseURL;
      if (!target.storageBucket && firebase.storageBucket) target.storageBucket = firebase.storageBucket;
      addNames(target.collections, firebase.collections);
    }
  }
  return merged;
}

async function scan(host: string, turnstile: string, api: Api, within: Within, on: Emit): Promise<void> {
  const start = await within(api.startScan(host, turnstile));
  if (isError(start)) return emitError(start, on);
  const { token, stacks, server, batches, bot, headerResults, stats } = start;
  on({ type: 'started', token, host: start.host, stacks, server, batches, bot, headerResults, stats });

  // Once a batch has answered, an expired token only cuts the scan short: what came back already makes a report.
  const plan = planBatches(stacks, start.host);
  for (let index = 0; index < batches; index++) {
    const results = await runBatch(api, within, token, index, plan[index] ?? []);
    if (!Array.isArray(results)) {
      if (index === 0 || results.error !== 'expired') return emitError(results, on);
      on({ type: 'results', results: timedOut([...plan.slice(index, batches).flat(), ...BUNDLE_CHECK_IDS]) });
      return on({ type: 'done', skippedBundles: start.skippedBundles });
    }
    on({ type: 'batch', index, results });
  }

  const fetched = await fetchTexts(api, within, start);
  const skippedBundles = start.skippedBundles + fetched.skipped;
  if (fetched.expired) {
    on({ type: 'results', results: timedOut(BUNDLE_CHECK_IDS) });
    return on({ type: 'done', skippedBundles });
  }
  on({ type: 'results', results: bundleResults(fetched.texts, start.bundles.length + start.skippedBundles > 0) });

  const backends = mergeBackends(fetched.texts);
  const next = fetched.texts.map(t => findNextVersion(t.text)).find(Boolean);
  await Promise.all([
    (async () => {
      if (!backends.supabase && !backends.firebase) return;
      const probed = await within(api.probeBackends(token, backends));
      on({ type: 'results', results: isError(probed) ? unverifiedBackends(backends) : probed.results });
    })(),
    (async () => {
      if (!next) return;
      const checked = await within(api.checkVersions(token, { next }));
      on({ type: 'results', results: isError(checked) ? timedOut(['next-cve']) : checked.results });
    })(),
  ]);

  on({ type: 'done', skippedBundles });
}

export async function runScan(host: string, turnstile: string, api: Api, on: Emit): Promise<void> {
  const limit = deadline(TOKEN_TTL_S * 1000);
  try {
    await scan(host, turnstile, api, limit.within, on);
  } finally {
    limit.clear();
  }
}
