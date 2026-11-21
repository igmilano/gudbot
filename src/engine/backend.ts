import { MAX_BACKEND_NAMES } from '../shared/config';
import { BACKEND_NAME, jwtRole } from '../shared/keys';
import type { Backends, CheckResult } from '../shared/types';
import { limiter, MAX_IN_FLIGHT, probeFetch, type Fetched, type ProbeError } from './fetcher';

type Supabase = NonNullable<Backends['supabase']>;
type Firebase = NonNullable<Backends['firebase']>;
type Get = (url: string, opts?: Parameters<typeof probeFetch>[1]) => Promise<Fetched | ProbeError>;

const SUPABASE_URL = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const KEY = /^[\x21-\x7e]{1,600}$/;
const JWT = /^eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const FIREBASE_API_KEY = /^AIza[0-9A-Za-z_-]{20,60}$/;
const PROJECT_ID = /^[a-z0-9-]{4,40}$/;
const BUCKET = /^[a-z0-9.-]{3,100}$/;
const BUCKET_SUFFIXES = ['.appspot.com', '.firebasestorage.app'];
const DATABASE_SUFFIXES = ['.firebaseio.com', '.firebasedatabase.app'];
const HOST_LABEL = /^[a-z0-9-]{1,63}$/;
const REFUSED = [401, 403, 404];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function names(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_BACKEND_NAMES) return null;
  if (!value.every(name => typeof name === 'string' && BACKEND_NAME.test(name))) return null;
  return [...new Set(value as string[])];
}

function isPublicSupabaseKey(key: unknown): key is string {
  if (typeof key !== 'string' || !KEY.test(key)) return false;
  return key.startsWith('sb_publishable_') || (JWT.test(key) && jwtRole(key) === 'anon');
}

function isDatabaseUrl(value: string): boolean {
  if (!value.startsWith('https://') || value.length > 261) return false;
  const host = value.slice('https://'.length);
  if (!DATABASE_SUFFIXES.some(suffix => host.endsWith(suffix))) return false;
  return host.split('.').every(label => HOST_LABEL.test(label));
}

function isBucket(value: unknown): value is string {
  return typeof value === 'string' && BUCKET.test(value) && BUCKET_SUFFIXES.some(suffix => value.endsWith(suffix));
}

function validSupabase(input: unknown): Supabase | null {
  if (!isRecord(input)) return null;
  const { url, key } = input;
  const tables = names(input.tables);
  if (typeof url !== 'string' || !SUPABASE_URL.test(url) || !isPublicSupabaseKey(key) || !tables) return null;
  return { url, key, tables };
}

function validFirebase(input: unknown): Firebase | null {
  if (!isRecord(input)) return null;
  const { projectId, apiKey, databaseURL, storageBucket } = input;
  const collections = names(input.collections);
  if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId) || typeof apiKey !== 'string' || !FIREBASE_API_KEY.test(apiKey) || !collections) return null;
  if (databaseURL !== undefined && (typeof databaseURL !== 'string' || !isDatabaseUrl(databaseURL))) return null;
  if (storageBucket !== undefined && !isBucket(storageBucket)) return null;
  return {
    projectId,
    apiKey,
    ...(databaseURL !== undefined && { databaseURL }),
    ...(storageBucket !== undefined && { storageBucket }),
    collections,
  };
}

/**
 * The only gate between client input and outbound requests: rebuilds the value from known fields only.
 * Each provider is all-or-nothing on its own; the call fails only when no provider survives.
 */
export function validateBackends(input: unknown): { ok: true; value: Backends } | { ok: false } {
  if (!isRecord(input)) return { ok: false };
  const supabase = validSupabase(input.supabase);
  const firebase = validFirebase(input.firebase);
  if (!supabase && !firebase) return { ok: false };
  return { ok: true, value: { ...(supabase && { supabase }), ...(firebase && { firebase }) } };
}

type Verdict = { status: 'fail'; evidence?: string } | { status: 'pass' } | { status: 'unknown'; reason: 'blocked' | 'ambiguous' };

const AMBIGUOUS: Verdict = { status: 'unknown', reason: 'ambiguous' };

function errorVerdict(got: ProbeError): { status: 'unknown'; reason: 'timeout' | 'ambiguous' } {
  return { status: 'unknown', reason: got.error === 'timeout' ? 'timeout' : 'ambiguous' };
}

function toResult(id: string, subject: string | undefined, got: Fetched | ProbeError, judge: (got: Fetched) => Verdict): CheckResult {
  const base = { id, ...(subject !== undefined && { subject }) };
  return { ...base, ...('error' in got ? errorVerdict(got) : judge(got)) };
}

function refusedOr(got: Fetched, okStatuses: number[], onOk: () => Verdict): Verdict {
  if (REFUSED.includes(got.status)) return { status: 'pass' };
  if (!okStatuses.includes(got.status)) return AMBIGUOUS;
  return onOk();
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// PostgREST answers "0-0/<total>" when it returned the row asked for and "*/<total>" when it returned none.
function returnedRow(got: Fetched): Verdict {
  const range = got.headers.get('content-range') ?? '';
  const slash = range.indexOf('/');
  if (slash < 0) return AMBIGUOUS;
  const rows = range.slice(0, slash);
  const total = range.slice(slash + 1);
  if (rows === '*') return { status: 'pass' };
  if (!/^\d{1,15}-\d{1,15}$/.test(rows)) return AMBIGUOUS;
  // The total is the planner's estimate, so it is shown as approximate.
  return /^\d{1,15}$/.test(total) && Number(total) > 0 ? { status: 'fail', evidence: `~${Number(total)}` } : { status: 'fail' };
}

function bucketList(got: Fetched): Verdict {
  const parsed = parseJson(got.body);
  if (Array.isArray(parsed)) return parsed.length > 0 ? { status: 'fail', evidence: String(parsed.length) } : { status: 'pass' };
  // A list cut at BODY_LIMIT no longer parses, but it can only be that long if it holds buckets.
  return got.body.trimStart().startsWith('[{') ? { status: 'fail' } : AMBIGUOUS;
}

function signupSetting(got: Fetched): Verdict {
  const at = got.body.indexOf('"disable_signup"');
  if (at < 0) return AMBIGUOUS;
  const colon = got.body.indexOf(':', at);
  if (colon < 0) return AMBIGUOUS;
  const value = got.body.slice(colon + 1, colon + 12).trimStart();
  if (value.startsWith('false')) return { status: 'fail' };
  if (value.startsWith('true')) return { status: 'pass' };
  return AMBIGUOUS;
}

function nonEmptyArray(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

function supabaseHeaders(key: string): Record<string, string> {
  // Publishable keys are not JWTs: Supabase takes them only in `apikey`.
  return key.startsWith('sb_') ? { apikey: key } : { apikey: key, authorization: `Bearer ${key}` };
}

async function probeSupabase(s: Supabase, get: Get): Promise<CheckResult[]> {
  const headers = supabaseHeaders(s.key);
  const everyResult = (verdict: Omit<CheckResult, 'id' | 'subject'>): CheckResult[] => [
    ...s.tables.map(subject => ({ id: 'supabase-table-readable', subject, ...verdict })),
    { id: 'supabase-bucket-list', ...verdict },
    { id: 'supabase-signup-open', ...verdict },
  ];

  // Settings needs nothing but a valid apikey, so it tells a refused key apart from a table anon cannot read.
  const settings = await get(`${s.url}/auth/v1/settings`, { headers });
  if ('error' in settings) return everyResult(errorVerdict(settings));
  if (settings.status === 401 || settings.status === 403) return everyResult({ status: 'unknown', reason: 'blocked' });
  if (settings.status !== 200) return everyResult(AMBIGUOUS);

  const probed = await Promise.all([
    ...s.tables.map(async table => toResult(
      'supabase-table-readable', table,
      // One row and a planner estimate: an exact count would make the database scan the whole table.
      await get(`${s.url}/rest/v1/${table}?select=*`, {
        method: 'HEAD',
        headers: { ...headers, range: '0-0', 'range-unit': 'items', prefer: 'count=planned' },
      }),
      got => refusedOr(got, [200, 206], () => returnedRow(got)),
    )),
    (async () => toResult(
      'supabase-bucket-list', undefined,
      await get(`${s.url}/storage/v1/bucket`, { headers }),
      got => refusedOr(got, [200], () => bucketList(got)),
    ))(),
  ]);
  return [...probed, { id: 'supabase-signup-open', ...signupSetting(settings) }];
}

function probeFirebase(f: Firebase, get: Get): Promise<CheckResult>[] {
  const probes: Promise<CheckResult>[] = [];
  if (f.databaseURL) {
    const url = `${f.databaseURL}/.json?shallow=true`;
    probes.push((async () => toResult('firebase-rtdb-open', undefined, await get(url),
      // `null` means rules that allow the read over an empty database, or a path the rules hide; it confirms nothing.
      got => refusedOr(got, [200], () => {
        const body = got.body.trim();
        return body === '' || body === 'null' ? AMBIGUOUS : { status: 'fail' };
      })))());
  }
  const documents = `https://firestore.googleapis.com/v1/projects/${f.projectId}/databases/(default)/documents`;
  for (const collection of f.collections) {
    const url = `${documents}/${collection}?pageSize=1&mask.fieldPaths=__name__&key=${encodeURIComponent(f.apiKey)}`;
    probes.push((async () => toResult('firebase-firestore-readable', collection, await get(url), got => {
      // A key restricted to the site's referrer or app is refused here even when the rules are open.
      if (got.status === 403 && got.body.includes('API_KEY_')) return { status: 'unknown', reason: 'blocked' };
      return refusedOr(got, [200], () => {
        const parsed = parseJson(got.body);
        if (!isRecord(parsed)) return AMBIGUOUS;
        return nonEmptyArray(parsed.documents) ? { status: 'fail' } : { status: 'pass' };
      });
    }))());
  }
  if (f.storageBucket) {
    const url = `https://firebasestorage.googleapis.com/v0/b/${f.storageBucket}/o?maxResults=1`;
    probes.push((async () => toResult('firebase-storage-list', undefined, await get(url),
      got => refusedOr(got, [200], () => {
        const parsed = parseJson(got.body);
        if (!isRecord(parsed)) return AMBIGUOUS;
        // Files that all live in folders show up as prefixes, not items.
        return nonEmptyArray(parsed.items) || nonEmptyArray(parsed.prefixes) ? { status: 'fail' } : { status: 'pass' };
      })))());
  }
  return probes;
}

/** Expects a value that already passed validateBackends. Sends only GET and HEAD, at most 2 * MAX_BACKEND_NAMES + 4 requests. */
export async function probeBackends(b: Backends, fetchFn: typeof fetch): Promise<CheckResult[]> {
  const limit = limiter(MAX_IN_FLIGHT);
  const get: Get = (url, opts = {}) => limit(() => probeFetch(url, opts, fetchFn));
  const [supabase, firebase] = await Promise.all([
    b.supabase ? probeSupabase(b.supabase, get) : [],
    Promise.all(b.firebase ? probeFirebase(b.firebase, get) : []),
  ]);
  return [...supabase, ...firebase];
}
