import { describe, expect, it } from 'vitest';
import { checkNext, nextResult, OSV_URL } from '../../src/engine/osv';
import { fakeNet, memoryCache } from '../helpers/net';

const range = (introduced: string, fixed: string) => ({ type: 'SEMVER', events: [{ introduced }, { fixed }] });
const vuln = (id: string, severity: string | undefined, ...ranges: ReturnType<typeof range>[]) => ({
  id, ...(severity && { database_specific: { severity } }), affected: [{ package: { name: 'next', ecosystem: 'npm' }, ranges }],
});

// The advisories OSV listed for next 15.5.27 on 2026-12-07.
const NEXT_15_5_27 = [
  vuln('GHSA-2464-fhr4-w9xw', 'CRITICAL', range('10.0.0', '15.5.28'), range('16.0.0', '16.4.1')),
  vuln('GHSA-7qx7-33qx-rqx2', 'MODERATE', range('15.0.0', '15.5.29'), range('16.0.0', '16.4.5')),
  vuln('GHSA-p3m5-59mp-jv5r', 'HIGH', range('13.0.0', '15.5.28'), range('16.0.0', '16.4.1')),
  vuln('GHSA-pc58-hwjq-p385', 'MODERATE', range('16.0.0', '16.4.5'), range('0', '15.5.29')),
];

describe('nextResult', () => {
  it('reports the worst severity, the first version that fixes every advisory and their ids', () => {
    expect(nextResult('15.5.27', NEXT_15_5_27)).toEqual({
      id: 'next-cve', status: 'fail', severity: 'critical',
      evidence: '15.5.27 → 15.5.29 · GHSA-2464-fhr4-w9xw, GHSA-7qx7-33qx-rqx2, GHSA-p3m5-59mp-jv5r, GHSA-pc58-hwjq-p385',
    });
  });

  it('passes a version with no advisories', () => {
    expect(nextResult('15.5.29', [])).toEqual({ id: 'next-cve', status: 'pass' });
  });

  it('leaves the fixed version out when an advisory has no fix, and counts ids past the cap', () => {
    const many = Array.from({ length: 12 }, (_, i) => vuln(`GHSA-aaaa-bbbb-${String(i).padStart(4, '0')}`, 'LOW', range('0', '13.0.0')));
    const unfixed = { id: 'GHSA-zzzz-zzzz-zzzz', database_specific: { severity: 'LOW' }, affected: [{ package: { name: 'next', ecosystem: 'npm' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }] }] }] };
    const result = nextResult('12.0.0', [...many, unfixed]);
    expect(result.severity).toBe('low');
    expect(result.evidence).toMatch(/^12\.0\.0 · GHSA-aaaa-bbbb-0000, .* \+3$/);
  });

  it('treats an advisory without severity as medium', () => {
    expect(nextResult('15.0.0', [vuln('GHSA-cccc-dddd-eeee', undefined, range('0', '15.0.1'))]).severity).toBe('medium');
  });
});

describe('checkNext', () => {
  it('asks OSV once per version and answers later scans from the cache', async () => {
    const net = fakeNet({ [OSV_URL]: () => Response.json({ vulns: NEXT_15_5_27 }) });
    const deps = { fetch: net.fetch, cache: memoryCache() };
    const first = await checkNext('15.5.27', deps);
    expect(first.severity).toBe('critical');
    expect(await checkNext('15.5.27', deps)).toEqual(first);
    expect(net.calls).toEqual([OSV_URL]);
  });

  it('answers unknown when OSV cannot be reached, without caching that', async () => {
    const cache = memoryCache();
    const down = fakeNet({ [OSV_URL]: () => new Response('busy', { status: 503 }) });
    expect(await checkNext('15.5.27', { fetch: down.fetch, cache })).toEqual({ id: 'next-cve', status: 'unknown', reason: 'timeout' });
    expect(cache.store.size).toBe(0);
  });
});
