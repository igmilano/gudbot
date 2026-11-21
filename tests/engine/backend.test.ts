import { describe, expect, it } from 'vitest';
import { getCheck } from '../../src/catalog';
import { probeBackends, validateBackends } from '../../src/engine/backend';
import { MAX_BACKEND_NAMES, USER_AGENT } from '../../src/shared/config';
import type { Backends, CheckResult } from '../../src/shared/types';
import { fakeNet, type Handler } from '../helpers/net';

const SUPABASE = 'https://abcdefghijklmnopqrst.supabase.co';
const SECRET_BODY = 'hunter2-row-content';

function jwt(payload: Record<string, unknown>): string {
  const b64 = (text: string) => btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify(payload))}.c2lnbmF0dXJlLWJ5dGVz`;
}

const ANON = jwt({ iss: 'supabase', ref: 'abcdefghijklmnopqrst', role: 'anon' });
const SERVICE = jwt({ iss: 'supabase', ref: 'abcdefghijklmnopqrst', role: 'service_role' });
const API_KEY = 'AIzaSyA1234567890abcdefghijklmnopqrstu';

const supabase = (over: Partial<NonNullable<Backends['supabase']>> = {}): Backends =>
  ({ supabase: { url: SUPABASE, key: ANON, tables: ['profiles'], ...over } });
const firebase = (over: Partial<NonNullable<Backends['firebase']>> = {}): Backends => ({
  firebase: {
    projectId: 'mi-app-123', apiKey: API_KEY, databaseURL: 'https://mi-app-123-default-rtdb.firebaseio.com',
    storageBucket: 'mi-app-123.appspot.com', collections: ['users'], ...over,
  },
});

describe('validateBackends', () => {
  it('accepts a Supabase project url with an anon key', () => {
    expect(validateBackends(supabase())).toEqual({ ok: true, value: supabase() });
  });

  it('accepts a publishable Supabase key', () => {
    expect(validateBackends(supabase({ key: 'sb_publishable_abcdefghijklmnop' })).ok).toBe(true);
  });

  it('rejects Supabase urls outside the exact project form', () => {
    for (const url of [
      'https://evil.com',
      'https://x.supabase.co.evil.com',
      'https://abcdefghijklmnopqrst.supabase.co.evil.com',
      'https://abcdefghijklmnopqrst.supabase.co/',
      'https://abcdefghijklmnopqrst.supabase.co/rest',
      'https://abcdefghijklmnopqrst.supabase.co:443',
      'https://user@abcdefghijklmnopqrst.supabase.co',
      'http://abcdefghijklmnopqrst.supabase.co',
      'https://ABCDEFGHIJKLMNOPQRST.supabase.co',
      'https://abcdefghijklmnopqrs.supabase.co',
      'https://x.supabase.co',
    ]) expect(validateBackends(supabase({ url })), url).toEqual({ ok: false });
  });

  it('accepts only anon JWTs and publishable keys for Supabase', () => {
    for (const key of [
      SERVICE,
      jwt({ role: 'authenticated' }),
      jwt({ ref: 'abcdefghijklmnopqrst' }),
      'eyJhbGciOiJIUzI1NiJ9.eyJub3QganNvbg.c2ln',
      'sb_secret_abcdefghijklmnop',
      'opaque-key-1234567890',
      `${ANON} `,
      '',
      'a b',
      'a\nb',
      `sb_publishable_${'x'.repeat(600)}`,
    ]) expect(validateBackends(supabase({ key })), JSON.stringify(key.slice(0, 30))).toEqual({ ok: false });
  });

  it('accepts only AIza-shaped Firebase api keys', () => {
    for (const apiKey of ['', 'AIza', 'AIzaSy short', `AIza${'x'.repeat(61)}`, 'BIzaSyA1234567890abcdefghijklmnopqrstu', 'opaque-key-1234567890'])
      expect(validateBackends(firebase({ apiKey })), apiKey).toEqual({ ok: false });
  });

  it('accepts a Firebase config on both database hosts and bucket hosts', () => {
    expect(validateBackends(firebase())).toEqual({ ok: true, value: firebase() });
    expect(validateBackends(firebase({
      databaseURL: 'https://mi-app-123-default-rtdb.europe-west1.firebasedatabase.app',
      storageBucket: 'mi-app-123.firebasestorage.app',
    })).ok).toBe(true);
  });

  it('rejects a databaseURL outside *.firebaseio.com and *.firebasedatabase.app', () => {
    for (const databaseURL of [
      'https://evil.com',
      'https://firebaseio.com',
      'https://x.firebaseio.com.evil.com',
      'http://x.firebaseio.com',
      'https://x.firebaseio.com:8443',
      'https://u:p@x.firebaseio.com',
      'https://x.firebaseio.com/path',
      'https://x.firebaseio.com?a=1',
      'https://x..firebaseio.com',
    ]) expect(validateBackends(firebase({ databaseURL })), databaseURL).toEqual({ ok: false });
  });

  it('rejects bad project ids and buckets', () => {
    for (const projectId of ['abc', 'Mi-App', 'a/b', 'x'.repeat(41)])
      expect(validateBackends(firebase({ projectId })), projectId).toEqual({ ok: false });
    for (const storageBucket of ['evil.com', 'x.appspot.com.evil.com', 'a/b.appspot.com', `${'x'.repeat(100)}.appspot.com`])
      expect(validateBackends(firebase({ storageBucket })), storageBucket).toEqual({ ok: false });
  });

  it('rejects names that are not [A-Za-z0-9_]{1,63}', () => {
    for (const name of ['', 'a-b', 'a/b', '../x', 'a b', 'x'.repeat(64)]) {
      expect(validateBackends(supabase({ tables: [name] })), name).toEqual({ ok: false });
      expect(validateBackends(firebase({ collections: [name] })), name).toEqual({ ok: false });
    }
  });

  it('rejects more than MAX_BACKEND_NAMES names', () => {
    const names = Array.from({ length: MAX_BACKEND_NAMES + 1 }, (_, i) => `t${i}`);
    expect(validateBackends(supabase({ tables: names }))).toEqual({ ok: false });
    expect(validateBackends(firebase({ collections: names }))).toEqual({ ok: false });
    expect(validateBackends(supabase({ tables: names.slice(1) })).ok).toBe(true);
  });

  it('rejects values of the wrong shape and drops unknown fields', () => {
    for (const value of [null, 42, 'x', [], {}, { supabase: null }, { supabase: { url: SUPABASE, key: ANON } }, { firebase: { projectId: 'mi-app-123' } }])
      expect(validateBackends(value), JSON.stringify(value)).toEqual({ ok: false });
    const extra = { ...supabase(), other: 'https://evil.com', } as unknown;
    expect(validateBackends(extra)).toEqual({ ok: true, value: supabase() });
  });

  it('keeps a valid provider when the other one is invalid', () => {
    expect(validateBackends({ ...supabase(), ...firebase({ projectId: 'Bad/Id' }) })).toEqual({ ok: true, value: supabase() });
    expect(validateBackends({ ...supabase({ url: 'https://evil.com' }), ...firebase() })).toEqual({ ok: true, value: firebase() });
    expect(validateBackends({ ...supabase({ tables: ['a', '../b'] }), ...firebase({ collections: ['../c'] }) })).toEqual({ ok: false });
  });
});

interface Call { url: string; method: string; headers: Headers; redirect?: RequestRedirect; hasSignal: boolean }

function net(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const fake = fakeNet(Object.fromEntries(Object.entries(routes).map(([prefix, handler]) => [prefix, (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET', headers: new Headers(init?.headers), redirect: init?.redirect, hasSignal: !!init?.signal });
    return handler(url, init);
  }])));
  return { fetch: fake.fetch, calls };
}

function byId(results: CheckResult[], id: string, subject?: string): CheckResult {
  const found = results.find(r => r.id === id && r.subject === subject);
  if (!found) throw new Error(`no result ${id} ${subject ?? ''}`);
  return found;
}

function expectNoBodyText(results: CheckResult[]) {
  expect(JSON.stringify(results)).not.toContain('hunter2');
}

const range = (value: string): Handler => () => new Response(null, { status: 200, headers: { 'content-range': value } });

describe('probeBackends: Supabase', () => {
  const routes = (table: Handler): Record<string, Handler> => ({
    [`${SUPABASE}/rest/v1/`]: table,
    [`${SUPABASE}/storage/v1/bucket`]: () => Response.json([]),
    [`${SUPABASE}/auth/v1/settings`]: () => Response.json({ external: { email: true }, disable_signup: true }),
  });

  it('sends HEAD for one row with a planned count to each table, GET to buckets and settings, all with the project headers', async () => {
    const { fetch, calls } = net(routes(range('*/0')));
    await probeBackends(supabase({ tables: ['profiles', 'orders'] }), fetch);
    expect(calls.map(c => `${c.method} ${c.url}`).sort()).toEqual([
      `GET ${SUPABASE}/auth/v1/settings`,
      `GET ${SUPABASE}/storage/v1/bucket`,
      `HEAD ${SUPABASE}/rest/v1/orders?select=*`,
      `HEAD ${SUPABASE}/rest/v1/profiles?select=*`,
    ]);
    for (const call of calls) {
      expect(call.headers.get('apikey')).toBe(ANON);
      expect(call.headers.get('authorization')).toBe(`Bearer ${ANON}`);
      expect(call.headers.get('user-agent')).toBe(USER_AGENT);
      expect(call.redirect).toBe('manual');
      expect(call.hasSignal).toBe(true);
    }
    for (const call of calls.filter(c => c.method === 'HEAD')) {
      expect(call.headers.get('prefer')).toBe('count=planned');
      expect(call.headers.get('range')).toBe('0-0');
      expect(call.headers.get('range-unit')).toBe('items');
    }
  });

  it('sends a publishable key only as apikey, never as a bearer token', async () => {
    const key = 'sb_publishable_abcdefghijklmnop';
    const { fetch, calls } = net(routes(range('*/0')));
    await probeBackends(supabase({ key }), fetch);
    for (const call of calls) {
      expect(call.headers.get('apikey')).toBe(key);
      expect(call.headers.get('authorization')).toBeNull();
    }
  });

  it('fails a table that returns a row, with the estimated total as evidence', async () => {
    const { fetch } = net(routes(range('0-0/1240')));
    const results = await probeBackends(supabase(), fetch);
    expect(byId(results, 'supabase-table-readable', 'profiles')).toEqual({
      id: 'supabase-table-readable', status: 'fail', subject: 'profiles', evidence: '~1240',
    });
  });

  it('fails a table that returns a row without evidence when the estimate is not a positive number', async () => {
    for (const value of ['0-0/*', '0-0/0', '0-0/abc']) {
      const { fetch } = net(routes(range(value)));
      const results = await probeBackends(supabase(), fetch);
      expect(byId(results, 'supabase-table-readable', 'profiles'), value).toEqual({
        id: 'supabase-table-readable', status: 'fail', subject: 'profiles',
      });
    }
  });

  it('passes a table on */0, */*, an estimate with no rows returned, 401 and 404', async () => {
    for (const handler of [range('*/0'), range('*/*'), range('*/1240'), () => new Response(SECRET_BODY, { status: 401 }), () => new Response(SECRET_BODY, { status: 404 })]) {
      const { fetch } = net(routes(handler));
      const results = await probeBackends(supabase(), fetch);
      expect(byId(results, 'supabase-table-readable', 'profiles')).toEqual({ id: 'supabase-table-readable', status: 'pass', subject: 'profiles' });
      expectNoBodyText(results);
    }
  });

  it('leaves a table unknown when the range is missing or unreadable', async () => {
    for (const handler of [range('garbage'), range('a-b/1'), () => new Response(null, { status: 200 }), () => new Response(null, { status: 500 })]) {
      const { fetch } = net(routes(handler));
      const results = await probeBackends(supabase(), fetch);
      expect(byId(results, 'supabase-table-readable', 'profiles')).toEqual({
        id: 'supabase-table-readable', status: 'unknown', subject: 'profiles', reason: 'ambiguous',
      });
    }
  });

  it('fails a non-empty bucket list with the count and passes an empty one', async () => {
    const bucket = { id: SECRET_BODY, name: SECRET_BODY, public: false };
    const full = net({ ...routes(range('*/0')), [`${SUPABASE}/storage/v1/bucket`]: () => Response.json([bucket, bucket]) });
    const failed = await probeBackends(supabase(), full.fetch);
    expect(byId(failed, 'supabase-bucket-list')).toEqual({ id: 'supabase-bucket-list', status: 'fail', evidence: '2' });
    expectNoBodyText(failed);

    const empty = net(routes(range('*/0')));
    expect(byId(await probeBackends(supabase(), empty.fetch), 'supabase-bucket-list')).toEqual({ id: 'supabase-bucket-list', status: 'pass' });
  });

  it('fails a bucket list cut at the body limit without a count', async () => {
    const many = JSON.stringify(Array.from({ length: 200 }, (_, i) => ({ id: `b${i}`, name: SECRET_BODY })));
    const { fetch } = net({ ...routes(range('*/0')), [`${SUPABASE}/storage/v1/bucket`]: () => new Response(many, { status: 200 }) });
    expect(byId(await probeBackends(supabase(), fetch), 'supabase-bucket-list')).toEqual({ id: 'supabase-bucket-list', status: 'fail' });
  });

  it('reports open signup only when disable_signup is false', async () => {
    const settings = (body: string) => net({ ...routes(range('*/0')), [`${SUPABASE}/auth/v1/settings`]: () => new Response(body, { status: 200 }) });
    expect(byId(await probeBackends(supabase(), settings('{"external":{},"disable_signup": false}').fetch), 'supabase-signup-open'))
      .toEqual({ id: 'supabase-signup-open', status: 'fail' });
    expect(byId(await probeBackends(supabase(), settings('{"disable_signup":true}').fetch), 'supabase-signup-open'))
      .toEqual({ id: 'supabase-signup-open', status: 'pass' });
    expect(byId(await probeBackends(supabase(), settings('{"other":1}').fetch), 'supabase-signup-open'))
      .toEqual({ id: 'supabase-signup-open', status: 'unknown', reason: 'ambiguous' });
  });

  it('checks the key on settings first and only then probes tables and buckets', async () => {
    const order: string[] = [];
    let settingsDone = false;
    const { fetch } = net({
      [`${SUPABASE}/auth/v1/settings`]: async () => {
        order.push('settings');
        await new Promise(resolve => setTimeout(resolve, 5));
        settingsDone = true;
        return Response.json({ disable_signup: true });
      },
      [`${SUPABASE}/rest/v1/`]: () => { order.push(`table:${settingsDone}`); return new Response(null, { status: 200, headers: { 'content-range': '*/0' } }); },
      [`${SUPABASE}/storage/v1/bucket`]: () => { order.push(`bucket:${settingsDone}`); return Response.json([]); },
    });
    await probeBackends(supabase(), fetch);
    expect(order).toEqual(['settings', 'table:true', 'bucket:true']);
  });

  it('reports every Supabase result blocked when the key itself is refused, and probes nothing else', async () => {
    for (const status of [401, 403]) {
      const { fetch, calls } = net({
        ...routes(() => new Response(null, { status: 401 })),
        [`${SUPABASE}/auth/v1/settings`]: () => Response.json({ message: `Invalid API key ${SECRET_BODY}` }, { status }),
      });
      const results = await probeBackends(supabase({ tables: ['profiles', 'orders'] }), fetch);
      expect(results).toEqual([
        { id: 'supabase-table-readable', status: 'unknown', subject: 'profiles', reason: 'blocked' },
        { id: 'supabase-table-readable', status: 'unknown', subject: 'orders', reason: 'blocked' },
        { id: 'supabase-bucket-list', status: 'unknown', reason: 'blocked' },
        { id: 'supabase-signup-open', status: 'unknown', reason: 'blocked' },
      ]);
      expect(calls.map(c => c.url)).toEqual([`${SUPABASE}/auth/v1/settings`]);
    }
  });

  it('reports every Supabase result ambiguous when settings answers something unexpected', async () => {
    const { fetch, calls } = net({ ...routes(range('*/9')), [`${SUPABASE}/auth/v1/settings`]: () => new Response(null, { status: 500 }) });
    const results = await probeBackends(supabase(), fetch);
    expect(results).toHaveLength(3);
    for (const result of results) expect(result).toMatchObject({ status: 'unknown', reason: 'ambiguous' });
    expect(calls).toHaveLength(1);
  });

  it('marks every Supabase result unknown when settings cannot be reached', async () => {
    const { fetch, calls } = net({});
    const results = await probeBackends(supabase(), fetch);
    expect(results).toHaveLength(3);
    for (const result of results) expect(result).toMatchObject({ status: 'unknown', reason: 'ambiguous' });
    expect(calls).toEqual([]);
  });
});

describe('probeBackends: Firebase', () => {
  const RTDB = 'https://mi-app-123-default-rtdb.firebaseio.com';
  const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/mi-app-123/databases/(default)/documents/';
  const STORAGE = 'https://firebasestorage.googleapis.com/v0/b/mi-app-123.appspot.com/o';

  const routes = (over: Record<string, Handler> = {}): Record<string, Handler> => ({
    [`${RTDB}/`]: () => new Response('{"error":"Permission denied"}', { status: 401 }),
    [FIRESTORE]: () => Response.json({ error: { code: 403, status: 'PERMISSION_DENIED' } }, { status: 403 }),
    [STORAGE]: () => Response.json({ error: { code: 403 } }, { status: 403 }),
    ...over,
  });

  it('sends GET to the exact endpoints with the project user agent', async () => {
    const { fetch, calls } = net(routes());
    await probeBackends(firebase({ collections: ['users', 'orders'] }), fetch);
    expect(calls.map(c => `${c.method} ${c.url}`).sort()).toEqual([
      `GET ${STORAGE}?maxResults=1`,
      `GET ${FIRESTORE}orders?pageSize=1&mask.fieldPaths=__name__&key=${API_KEY}`,
      `GET ${FIRESTORE}users?pageSize=1&mask.fieldPaths=__name__&key=${API_KEY}`,
      `GET ${RTDB}/.json?shallow=true`,
    ]);
    for (const call of calls) {
      expect(call.headers.get('user-agent')).toBe(USER_AGENT);
      expect(call.redirect).toBe('manual');
    }
  });

  it('passes when every endpoint refuses', async () => {
    const results = await probeBackends(firebase(), net(routes()).fetch);
    expect(results).toEqual(expect.arrayContaining([
      { id: 'firebase-rtdb-open', status: 'pass' },
      { id: 'firebase-firestore-readable', status: 'pass', subject: 'users' },
      { id: 'firebase-storage-list', status: 'pass' },
    ]));
    expect(results).toHaveLength(3);
  });

  it('fails an open Realtime Database and leaves one that answers null unknown', async () => {
    const open = net(routes({ [`${RTDB}/`]: () => Response.json({ [SECRET_BODY]: true }) }));
    const results = await probeBackends(firebase(), open.fetch);
    expect(byId(results, 'firebase-rtdb-open')).toEqual({ id: 'firebase-rtdb-open', status: 'fail' });
    expectNoBodyText(results);

    const empty = net(routes({ [`${RTDB}/`]: () => new Response('null\n', { status: 200 }) }));
    expect(byId(await probeBackends(firebase(), empty.fetch), 'firebase-rtdb-open'))
      .toEqual({ id: 'firebase-rtdb-open', status: 'unknown', reason: 'ambiguous' });
  });

  it('fails a readable collection, passes an empty one', async () => {
    const doc = { name: `projects/mi-app-123/databases/(default)/documents/users/${SECRET_BODY}` };
    const readable = net(routes({ [FIRESTORE]: () => Response.json({ documents: [doc], nextPageToken: SECRET_BODY }) }));
    const results = await probeBackends(firebase(), readable.fetch);
    expect(byId(results, 'firebase-firestore-readable', 'users')).toEqual({ id: 'firebase-firestore-readable', status: 'fail', subject: 'users' });
    expectNoBodyText(results);

    const empty = net(routes({ [FIRESTORE]: () => Response.json({}) }));
    expect(byId(await probeBackends(firebase(), empty.fetch), 'firebase-firestore-readable', 'users')).toMatchObject({ status: 'pass' });
  });

  it('leaves a collection unknown when the API key is restricted', async () => {
    const blocked = net(routes({
      [FIRESTORE]: () => Response.json({ error: { status: 'PERMISSION_DENIED', details: [{ reason: 'API_KEY_HTTP_REFERRER_BLOCKED' }] } }, { status: 403 }),
    }));
    expect(byId(await probeBackends(firebase(), blocked.fetch), 'firebase-firestore-readable', 'users'))
      .toEqual({ id: 'firebase-firestore-readable', status: 'unknown', subject: 'users', reason: 'blocked' });
  });

  it('fails a listable bucket and passes an empty listing', async () => {
    for (const body of [{ items: [{ name: SECRET_BODY, bucket: 'mi-app-123.appspot.com' }] }, { prefixes: [`${SECRET_BODY}/`], items: [] }]) {
      const listable = net(routes({ [STORAGE]: () => Response.json(body) }));
      const results = await probeBackends(firebase(), listable.fetch);
      expect(byId(results, 'firebase-storage-list')).toEqual({ id: 'firebase-storage-list', status: 'fail' });
      expectNoBodyText(results);
    }
    const empty = net(routes({ [STORAGE]: () => Response.json({ prefixes: [], items: [] }) }));
    expect(byId(await probeBackends(firebase(), empty.fetch), 'firebase-storage-list')).toEqual({ id: 'firebase-storage-list', status: 'pass' });
  });

  it('skips the database and storage probes when the config has no url or bucket', async () => {
    const { fetch, calls } = net(routes());
    const results = await probeBackends(firebase({ databaseURL: undefined, storageBucket: undefined, collections: [] }), fetch);
    expect(results).toEqual([]);
    expect(calls).toEqual([]);
  });
});

describe('probeBackends: request budget', () => {
  it('never sends a POST and stays within 50 subrequests at maximum input', async () => {
    const names = Array.from({ length: MAX_BACKEND_NAMES }, (_, i) => `n${i}`);
    const { fetch, calls } = net({
      'https://': () => new Response(null, { status: 404 }),
      [`${SUPABASE}/auth/v1/settings`]: () => Response.json({ disable_signup: true }),
    });
    const results = await probeBackends({ ...supabase({ tables: names }), ...firebase({ collections: names }) }, fetch);
    expect(calls.length).toBe(34);
    expect(results).toHaveLength(34);
    expect(calls.every(c => c.method === 'GET' || c.method === 'HEAD')).toBe(true);
    for (const id of new Set(results.map(r => r.id))) {
      const provider = id.startsWith('supabase-') ? 'supabase' : 'firebase';
      expect(getCheck(id)?.probe, id).toEqual({ kind: 'backend', provider });
    }
  });
});

describe('probeBackends: concurrency', () => {
  it('keeps at most 6 requests in flight and returns results in a stable order', async () => {
    let inFlight = 0;
    let peak = 0;
    const slow: Handler = async url => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise(resolve => setTimeout(resolve, 2));
      inFlight--;
      return url.includes('/auth/v1/settings') ? Response.json({ disable_signup: true }) : new Response(null, { status: 404 });
    };
    const names = Array.from({ length: MAX_BACKEND_NAMES }, (_, i) => `n${i}`);
    const { fetch } = net({ 'https://': slow });
    const results = await probeBackends({ ...supabase({ tables: names }), ...firebase({ collections: names }) }, fetch);
    expect(peak).toBe(6);
    expect(results.map(r => `${r.id}:${r.subject ?? ''}`)).toEqual([
      ...names.map(n => `supabase-table-readable:${n}`),
      'supabase-bucket-list:',
      'supabase-signup-open:',
      'firebase-rtdb-open:',
      ...names.map(n => `firebase-firestore-readable:${n}`),
      'firebase-storage-list:',
    ]);
  });
});
