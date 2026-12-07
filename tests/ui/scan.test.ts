import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATALOG, planBatches } from '../../src/catalog/index';
import { MAX_BACKEND_NAMES, MAX_BUNDLES, TOKEN_TTL_S } from '../../src/shared/config';
import type { Backends, CheckResult, StartOk } from '../../src/shared/types';
import type { Api, ApiError } from '../../src/ui/api';
import { runScan, type ScanEvent } from '../../src/ui/scan';

const STATS = { day: '2026-11-21', used: 89, total: 4831, limit: 300, resetsAt: '2026-11-22T00:00:00Z' };
const PLAN = planBatches([], 'example.com');
const BUNDLE_IDS = CATALOG.filter(c => c.probe.kind === 'bundle').map(c => c.id);
const AWS_KEY = 'AKIA' + 'ABCDEFGHIJKLMNOP';

function startOk(overrides: Partial<StartOk> = {}): StartOk {
  return {
    token: 'tok', host: 'ejemplo.com', page: 'https://ejemplo.com/', stacks: [], server: 'nginx', batches: PLAN.length, bot: 88,
    headerResults: [{ id: 'x-content-type', status: 'fail' }], bundles: [], skippedBundles: 0, stats: STATS,
    ...overrides,
  };
}

const batchResults = (index: number): CheckResult[] => PLAN[index].map(id => ({ id, status: 'pass' }));

function fakeApi(overrides: Partial<Api> = {}): Api {
  return {
    getStats: vi.fn(async () => STATS),
    startScan: vi.fn(async () => startOk()),
    runBatchCall: vi.fn(async (_token: string, index: number) => ({ results: batchResults(index) })),
    fetchBundle: vi.fn(async () => ({ text: '<html></html>', hasMap: false })),
    probeBackends: vi.fn(async () => ({ results: [] })),
    checkVersions: vi.fn(async () => ({ results: [] })),
    ...overrides,
  };
}

async function scan(api: Api): Promise<ScanEvent[]> {
  const events: ScanEvent[] = [];
  await runScan('ejemplo.com', 'ts-token', api, e => events.push(e));
  return events;
}

const byType = <T extends ScanEvent['type']>(events: ScanEvent[], type: T) =>
  events.filter((e): e is Extract<ScanEvent, { type: T }> => e.type === type);

describe('runScan', () => {
  it('emits started, one batch per batch in order and done', async () => {
    const api = fakeApi();
    const events = await scan(api);
    expect(api.startScan).toHaveBeenCalledWith('ejemplo.com', 'ts-token');
    expect(events[0]).toEqual({
      type: 'started', token: 'tok', host: 'ejemplo.com', stacks: [], server: 'nginx', batches: PLAN.length, bot: 88,
      headerResults: [{ id: 'x-content-type', status: 'fail' }], stats: STATS,
    });
    const batches = byType(events, 'batch');
    expect(batches.map(b => b.index)).toEqual(PLAN.map((_, i) => i));
    expect(batches[0].results).toEqual(batchResults(0));
    expect(events.at(-1)).toEqual({ type: 'done', skippedBundles: 0 });
  });

  it('fetches the page and every bundle after the batches and adds the secrets found', async () => {
    const calls: string[] = [];
    const api = fakeApi({
      runBatchCall: vi.fn(async (_t: string, index: number) => { calls.push(`batch ${index}`); return { results: batchResults(index) }; }),
      startScan: vi.fn(async () => startOk({ bundles: ['https://ejemplo.com/assets/app.js'] })),
      fetchBundle: vi.fn(async (_t: string, url: string) => {
        calls.push(url);
        return url.endsWith('app.js') ? { text: `const k = "${AWS_KEY}";`, hasMap: true } : { text: '<html></html>', hasMap: false };
      }),
    });
    const events = await scan(api);
    expect(calls.slice(0, PLAN.length)).toEqual(PLAN.map((_, i) => `batch ${i}`));
    expect(calls.slice(PLAN.length).sort()).toEqual(['https://ejemplo.com/', 'https://ejemplo.com/assets/app.js']);
    const [results] = byType(events, 'results');
    const byId = new Map(results.results.map(r => [r.id, r]));
    expect([...byId.keys()].sort()).toEqual([...BUNDLE_IDS].sort());
    expect(byId.get('secret-aws')).toEqual({ id: 'secret-aws', status: 'fail', evidence: 'AKIAAB••••' });
    expect(byId.get('sourcemap')).toEqual({ id: 'sourcemap', status: 'fail', evidence: '/assets/app.js.map' });
    expect(byId.get('secret-stripe-live')).toEqual({ id: 'secret-stripe-live', status: 'pass' });
  });

  it('marks bundle checks unknown when no text could be fetched', async () => {
    const api = fakeApi({ fetchBundle: vi.fn(async (): Promise<ApiError> => ({ error: 'unreachable' })) });
    const events = await scan(api);
    const [results] = byType(events, 'results');
    expect(results.results.every(r => r.status === 'unknown')).toBe(true);
    expect(results.results.find(r => r.id === 'sourcemap')).toEqual({ id: 'sourcemap', status: 'unknown', reason: 'ambiguous' });
    expect(events.at(-1)?.type).toBe('done');
  });

  it('does not call source maps fine when no script text was read', async () => {
    const api = fakeApi({
      startScan: vi.fn(async () => startOk({ bundles: ['https://ejemplo.com/app.js'] })),
      fetchBundle: vi.fn(async (_t: string, url: string): Promise<{ text: string; hasMap: boolean } | ApiError> =>
        url.endsWith('.js') ? { error: 'unreachable' } : { text: '<html></html>', hasMap: false }),
    });
    const events = await scan(api);
    const [results] = byType(events, 'results');
    expect(results.results.find(r => r.id === 'sourcemap')).toEqual({ id: 'sourcemap', status: 'unknown', reason: 'ambiguous' });
    expect(results.results.find(r => r.id === 'secret-aws')).toEqual({ id: 'secret-aws', status: 'unknown', reason: 'ambiguous' });
    expect(events.at(-1)).toEqual({ type: 'done', skippedBundles: 1 });
  });

  it('does not call secret checks fine when the page listed scripts and none was read', async () => {
    const api = fakeApi({ startScan: vi.fn(async () => startOk({ bundles: [], skippedBundles: 2 })) });
    const [results] = byType(await scan(api), 'results');
    const secretIds = BUNDLE_IDS.filter(id => id.startsWith('secret-'));
    expect(secretIds.length).toBeGreaterThan(0);
    for (const id of secretIds) expect(results.results.find(r => r.id === id)).toEqual({ id, status: 'unknown', reason: 'ambiguous' });
    expect(results.results.find(r => r.id === 'next-data-env')).toEqual({ id: 'next-data-env', status: 'pass' });
  });

  it('still reports a secret found in the page when no script was read', async () => {
    const api = fakeApi({
      startScan: vi.fn(async () => startOk({ skippedBundles: 1 })),
      fetchBundle: vi.fn(async () => ({ text: `<script>const k = "${AWS_KEY}"</script>`, hasMap: false })),
    });
    const [results] = byType(await scan(api), 'results');
    expect(results.results.find(r => r.id === 'secret-aws')).toEqual({ id: 'secret-aws', status: 'fail', evidence: 'AKIAAB••••' });
    expect(results.results.find(r => r.id === 'secret-stripe-live')).toEqual({ id: 'secret-stripe-live', status: 'unknown', reason: 'ambiguous' });
  });

  it('calls secret checks fine on a page that lists no scripts', async () => {
    const [results] = byType(await scan(fakeApi()), 'results');
    expect(results.results.find(r => r.id === 'secret-aws')).toEqual({ id: 'secret-aws', status: 'pass' });
  });

  it('fetches the final home page that start returned', async () => {
    const api = fakeApi({ startScan: vi.fn(async () => startOk({ page: 'https://ejemplo.com/es/?a=1' })) });
    await scan(api);
    expect(vi.mocked(api.fetchBundle).mock.calls.map(([, url]) => url)).toEqual(['https://ejemplo.com/es/?a=1']);
  });

  it('calls source maps fine once a script was read without one', async () => {
    const api = fakeApi({ startScan: vi.fn(async () => startOk({ bundles: ['https://ejemplo.com/app.mjs'] })) });
    const [results] = byType(await scan(api), 'results');
    expect(results.results.find(r => r.id === 'sourcemap')).toEqual({ id: 'sourcemap', status: 'pass' });
  });

  it('skips bundles on another host or past the limit and counts them as not checked', async () => {
    const own = Array.from({ length: MAX_BUNDLES + 1 }, (_, i) => `https://ejemplo.com/b${i}.js`);
    const api = fakeApi({
      startScan: vi.fn(async () => startOk({
        bundles: ['https://cdn.otro.com/x.js', 'https://ejemplo.com:8443/p.js', 'http://ejemplo.com/h.js', ...own],
        skippedBundles: 2,
      })),
    });
    const events = await scan(api);
    const urls = vi.mocked(api.fetchBundle).mock.calls.map(([, url]) => url);
    expect(urls).toHaveLength(MAX_BUNDLES + 1);
    expect(urls).toEqual(['https://ejemplo.com/', ...own.slice(0, MAX_BUNDLES)]);
    expect(events.at(-1)).toEqual({ type: 'done', skippedBundles: 6 });
  });

  it('checks the Next.js version found in the bundles and marks it unverified when that fails', async () => {
    const checked: CheckResult[] = [{ id: 'next-cve', status: 'fail', severity: 'critical', evidence: '15.5.27 → 15.5.28 · GHSA-2464-fhr4-w9xw' }];
    const bundle = { text: 'window.next={version:"15.5.27",appDir:!0}', hasMap: false };
    const api = fakeApi({ fetchBundle: vi.fn(async () => bundle), checkVersions: vi.fn(async () => ({ results: checked })) });
    const events = await scan(api);
    expect(api.checkVersions).toHaveBeenCalledWith('tok', { next: '15.5.27' });
    expect(byType(events, 'results').at(-1)?.results).toEqual(checked);

    const down = fakeApi({ fetchBundle: vi.fn(async () => bundle), checkVersions: vi.fn(async (): Promise<ApiError> => ({ error: 'unreachable' })) });
    expect(byType(await scan(down), 'results').at(-1)?.results).toEqual([{ id: 'next-cve', status: 'unknown', reason: 'timeout' }]);
  });

  it('skips the version check when no Next.js version shows up', async () => {
    const api = fakeApi();
    await scan(api);
    expect(api.checkVersions).not.toHaveBeenCalled();
  });

  it('probes the backends once when the texts reveal one', async () => {
    const supabase = 'https://abcdefghijklmnopqrst.supabase.co';
    const probed: CheckResult[] = [{ id: 'supabase-table-readable', status: 'fail', subject: 'profiles' }];
    const api = fakeApi({
      fetchBundle: vi.fn(async () => ({ text: `createClient("${supabase}", "sb_publishable_abcdefghijkl"); db.from('profiles')`, hasMap: false })),
      probeBackends: vi.fn(async () => ({ results: probed })),
    });
    const events = await scan(api);
    expect(api.probeBackends).toHaveBeenCalledTimes(1);
    expect(api.probeBackends).toHaveBeenCalledWith('tok', {
      supabase: { url: supabase, key: 'sb_publishable_abcdefghijkl', tables: ['profiles'] },
    });
    expect(byType(events, 'results')[1].results).toEqual(probed);
    expect(events.at(-1)?.type).toBe('done');
  });

  it('merges backends into one payload with the first project and capped names', async () => {
    const first = 'https://aaaaaaaaaaaaaaaaaaaa.supabase.co';
    const second = 'https://bbbbbbbbbbbbbbbbbbbb.supabase.co';
    const tables = (prefix: string) => Array.from({ length: 8 }, (_, i) => `db.from('${prefix}${i}')`).join(';');
    const fb = (extra: string) => `projectId: "demo-app", apiKey: "AIza${'x'.repeat(35)}", ${extra} collection(db, 'users')`;
    const texts = [
      `createClient("${first}", "sb_publishable_aaaaaaaaaaaa"); ${tables('a')}; ${fb('')}`,
      `createClient("${first}", "sb_publishable_aaaaaaaaaaaa"); ${tables('b')}; ${fb('storageBucket: "demo-app.appspot.com",')}`,
      `createClient("${second}", "sb_publishable_bbbbbbbbbbbb"); ${tables('c')}`,
    ];
    const api = fakeApi({
      startScan: vi.fn(async () => startOk({ bundles: ['https://ejemplo.com/1.js', 'https://ejemplo.com/2.js'] })),
      fetchBundle: vi.fn(async (_t: string, url: string) => ({ text: texts[url.endsWith('1.js') ? 1 : url.endsWith('2.js') ? 2 : 0], hasMap: false })),
    });
    await scan(api);
    expect(api.probeBackends).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(api.probeBackends).mock.calls[0][1] as Backends;
    expect(payload.supabase?.url).toBe(first);
    expect(payload.supabase?.key).toBe('sb_publishable_aaaaaaaaaaaa');
    expect(payload.supabase?.tables).toHaveLength(MAX_BACKEND_NAMES);
    expect(new Set(payload.supabase?.tables).size).toBe(MAX_BACKEND_NAMES);
    expect(payload.supabase?.tables.some(name => name.startsWith('c'))).toBe(false);
    expect(payload.firebase).toEqual({
      projectId: 'demo-app', apiKey: `AIza${'x'.repeat(35)}`, storageBucket: 'demo-app.appspot.com', collections: ['users'],
    });
  });

  it('does not call the backend endpoint when nothing was found', async () => {
    const api = fakeApi();
    const events = await scan(api);
    expect(api.probeBackends).not.toHaveBeenCalled();
    expect(byType(events, 'results')).toHaveLength(1);
  });

  it('lists the detected provider checks as unverified when the probe fails', async () => {
    const api = fakeApi({
      fetchBundle: vi.fn(async () => ({ text: 'createClient("https://abcdefghijklmnopqrst.supabase.co", "sb_publishable_abcdefghijkl"); db.from(\'profiles\')', hasMap: false })),
      probeBackends: vi.fn(async (): Promise<ApiError> => ({ error: 'unreachable' })),
    });
    const events = await scan(api);
    expect(byType(events, 'results')).toHaveLength(2);
    expect(byType(events, 'results')[1].results).toEqual([
      { id: 'supabase-table-readable', subject: 'profiles', status: 'unknown', reason: 'timeout' },
      { id: 'supabase-bucket-list', status: 'unknown', reason: 'timeout' },
      { id: 'supabase-signup-open', status: 'unknown', reason: 'timeout' },
    ]);
    expect(events.at(-1)?.type).toBe('done');
  });

  it('lists only the Firebase checks it could have run as unverified', async () => {
    const text = `projectId: "demo-app", apiKey: "AIza${'x'.repeat(35)}", storageBucket: "demo-app.appspot.com", collection(db, 'users')`;
    const api = fakeApi({
      fetchBundle: vi.fn(async () => ({ text, hasMap: false })),
      probeBackends: vi.fn(async (): Promise<ApiError> => ({ error: 'backends' })),
    });
    const events = await scan(api);
    expect(byType(events, 'results')[1].results).toEqual([
      { id: 'firebase-firestore-readable', subject: 'users', status: 'unknown', reason: 'timeout' },
      { id: 'firebase-storage-list', status: 'unknown', reason: 'timeout' },
    ]);
  });

  it('retries a batch once after a network failure', async () => {
    const runBatchCall = vi.fn(async (_t: string, index: number) => ({ results: batchResults(index) }))
      .mockResolvedValueOnce({ error: 'network' } as never);
    const events = await scan(fakeApi({ runBatchCall }));
    expect(runBatchCall).toHaveBeenCalledTimes(PLAN.length + 1);
    expect(byType(events, 'batch')[0].results).toEqual(batchResults(0));
  });

  it('marks a batch unknown when the retry fails too and keeps going', async () => {
    const runBatchCall = vi.fn(async (_t: string, index: number): Promise<{ results: CheckResult[] } | ApiError> =>
      index === 0 ? { error: 'network' } : { results: batchResults(index) });
    const events = await scan(fakeApi({ runBatchCall }));
    expect(runBatchCall.mock.calls.filter(([, i]) => i === 0)).toHaveLength(2);
    expect(byType(events, 'batch')[0].results).toEqual(PLAN[0].map(id => ({ id, status: 'unknown', reason: 'timeout' })));
    expect(byType(events, 'batch')).toHaveLength(PLAN.length);
    expect(events.at(-1)?.type).toBe('done');
  });

  it.each(['unexpected', 'unreachable'])('retries a batch answered %s and marks it unknown if it fails again', async (error) => {
    const runBatchCall = vi.fn(async (_t: string, index: number): Promise<{ results: CheckResult[] } | ApiError> =>
      index === 1 ? { error } : { results: batchResults(index) });
    const events = await scan(fakeApi({ runBatchCall }));
    expect(runBatchCall.mock.calls.filter(([, i]) => i === 1)).toHaveLength(2);
    expect(byType(events, 'batch')[1].results).toEqual(PLAN[1].map(id => ({ id, status: 'unknown', reason: 'timeout' })));
    expect(events.at(-1)?.type).toBe('done');
  });

  it('marks a batch unknown when the retry is refused as a replay', async () => {
    const runBatchCall = vi.fn(async (_t: string, index: number) => ({ results: batchResults(index) }))
      .mockResolvedValueOnce({ error: 'network' } as never)
      .mockResolvedValueOnce({ error: 'replay' } as never);
    const events = await scan(fakeApi({ runBatchCall }));
    expect(byType(events, 'batch')[0].results.every(r => r.status === 'unknown')).toBe(true);
    expect(events.at(-1)?.type).toBe('done');
  });

  it('emits expired on a 401 expired and asks for no more batches', async () => {
    const runBatchCall = vi.fn(async (): Promise<ApiError> => ({ error: 'expired' }));
    const api = fakeApi({ runBatchCall });
    const events = await scan(api);
    expect(runBatchCall).toHaveBeenCalledTimes(1);
    expect(events.at(-1)).toEqual({ type: 'expired' });
    expect(api.fetchBundle).not.toHaveBeenCalled();
  });

  it('keeps the report when the token expires during the bundle phase', async () => {
    const api = fakeApi({ fetchBundle: vi.fn(async (): Promise<ApiError> => ({ error: 'expired' })) });
    const events = await scan(api);
    expect(byType(events, 'batch')).toHaveLength(PLAN.length);
    const [results] = byType(events, 'results');
    expect(results.results).toEqual(BUNDLE_IDS.map(id => ({ id, status: 'unknown', reason: 'timeout' })));
    expect(api.probeBackends).not.toHaveBeenCalled();
    expect(events.at(-1)).toEqual({ type: 'done', skippedBundles: 0 });
  });

  it('keeps the report when the token expires during the backend probe', async () => {
    const api = fakeApi({
      fetchBundle: vi.fn(async () => ({ text: 'createClient("https://abcdefghijklmnopqrst.supabase.co", "sb_publishable_abcdefghijkl")', hasMap: false })),
      probeBackends: vi.fn(async (): Promise<ApiError> => ({ error: 'expired' })),
    });
    const events = await scan(api);
    expect(byType(events, 'results')).toHaveLength(2);
    expect(byType(events, 'results')[1].results.map(r => [r.id, r.status, r.reason]))
      .toEqual([['supabase-bucket-list', 'unknown', 'timeout'], ['supabase-signup-open', 'unknown', 'timeout']]);
    expect(events.at(-1)).toEqual({ type: 'done', skippedBundles: 0 });
  });

  it('keeps the finished batches when the token expires after the first one', async () => {
    const runBatchCall = vi.fn(async (_t: string, index: number): Promise<{ results: CheckResult[] } | ApiError> =>
      index < 2 ? { results: batchResults(index) } : { error: 'expired' });
    const api = fakeApi({ runBatchCall });
    const events = await scan(api);
    expect(byType(events, 'batch').map(b => b.index)).toEqual([0, 1]);
    expect(runBatchCall).toHaveBeenCalledTimes(3);
    const [results] = byType(events, 'results');
    expect(results.results).toEqual([
      ...PLAN.slice(2).flat().map(id => ({ id, status: 'unknown', reason: 'timeout' })),
      ...BUNDLE_IDS.map(id => ({ id, status: 'unknown', reason: 'timeout' })),
    ]);
    expect(api.fetchBundle).not.toHaveBeenCalled();
    expect(api.probeBackends).not.toHaveBeenCalled();
    expect(events.some(e => e.type === 'expired')).toBe(false);
    expect(events.at(-1)).toEqual({ type: 'done', skippedBundles: 0 });
  });

  it('counts bundles that could not be fetched as not checked', async () => {
    const api = fakeApi({
      startScan: vi.fn(async () => startOk({ bundles: ['https://ejemplo.com/a.js', 'https://ejemplo.com/b.js'], skippedBundles: 1 })),
      fetchBundle: vi.fn(async (_t: string, url: string): Promise<{ text: string; hasMap: boolean } | ApiError> =>
        url.endsWith('a.js') ? { error: 'replay' } : url.endsWith('b.js') ? { error: 'network' } : { text: '', hasMap: false }),
    });
    expect((await scan(api)).at(-1)).toEqual({ type: 'done', skippedBundles: 3 });
  });

  it('stops with an error on any other batch failure', async () => {
    const runBatchCall = vi.fn(async (): Promise<ApiError> => ({ error: 'replay' }));
    const events = await scan(fakeApi({ runBatchCall }));
    expect(runBatchCall).toHaveBeenCalledTimes(1);
    expect(events.at(-1)).toEqual({ type: 'error', error: 'replay' });
  });

  it('emits the start error with its code and details', async () => {
    const api = fakeApi({ startScan: vi.fn(async (): Promise<ApiError> => ({ error: 'cooldown', retryAfterS: 90 })) });
    const events = await scan(api);
    expect(events).toEqual([{ type: 'error', error: 'cooldown', retryAfterS: 90 }]);
    expect(api.runBatchCall).not.toHaveBeenCalled();
  });

  it('passes the suggested host of a redirect', async () => {
    const api = fakeApi({ startScan: vi.fn(async (): Promise<ApiError> => ({ error: 'redirect', to: 'otro.com' })) });
    expect(await scan(api)).toEqual([{ type: 'error', error: 'redirect', to: 'otro.com' }]);
  });

  describe('client deadline', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('emits expired when a batch never answers within the token lifetime', async () => {
      const api = fakeApi({ runBatchCall: vi.fn(() => new Promise<never>(() => {})) });
      const events: ScanEvent[] = [];
      const done = runScan('ejemplo.com', 'ts-token', api, e => events.push(e));
      await vi.advanceTimersByTimeAsync(TOKEN_TTL_S * 1000 - 1);
      expect(events.at(-1)?.type).toBe('started');
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(events.at(-1)).toEqual({ type: 'expired' });
    });

    it('keeps the finished batches when the deadline passes during a later batch', async () => {
      let calls = 0;
      const api = fakeApi({ runBatchCall: vi.fn(async (_t: string, index: number) => {
        if (calls++ === 0) return { results: batchResults(index) };
        return new Promise<never>(() => {});
      }) });
      const events: ScanEvent[] = [];
      const done = runScan('ejemplo.com', 'ts-token', api, e => events.push(e));
      await vi.advanceTimersByTimeAsync(TOKEN_TTL_S * 1000);
      await done;
      expect(byType(events, 'batch')).toHaveLength(1);
      expect(byType(events, 'results')[0].results.every(r => r.status === 'unknown' && r.reason === 'timeout')).toBe(true);
      expect(events.at(-1)).toEqual({ type: 'done', skippedBundles: 0 });
    });

    it('finishes the report when the bundle phase outlives the token', async () => {
      const api = fakeApi({ fetchBundle: vi.fn(() => new Promise<never>(() => {})) });
      const events: ScanEvent[] = [];
      const done = runScan('ejemplo.com', 'ts-token', api, e => events.push(e));
      await vi.advanceTimersByTimeAsync(TOKEN_TTL_S * 1000);
      await done;
      expect(byType(events, 'results')[0].results.every(r => r.status === 'unknown' && r.reason === 'timeout')).toBe(true);
      expect(events.at(-1)).toEqual({ type: 'done', skippedBundles: 0 });
    });
  });
});
