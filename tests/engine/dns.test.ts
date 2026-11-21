import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCheck } from '../../src/catalog/index';
import { PROBE_TIMEOUT_MS } from '../../src/shared/config';
import { dnsChecks } from '../../src/catalog/dns';
import { runDnsCheck } from '../../src/engine/dns';
import type { Check } from '../../src/shared/types';
import { dohFake } from '../helpers/doh';

function check(id: string): Check {
  const found = getCheck(id);
  if (!found) throw new Error(`missing check ${id}`);
  return found;
}

function recordingFake(inner: typeof fetch): { fetchFn: typeof fetch; queries: string[] } {
  const queries: string[] = [];
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    queries.push(`${url.searchParams.get('name')} ${url.searchParams.get('type')}`);
    expect(init?.method ?? 'GET').toBe('GET');
    return inner(input, init);
  }) as typeof fetch;
  return { fetchFn, queries };
}

describe('dns catalog', () => {
  it('declares spf and dmarc as medium and caa as info', () => {
    expect(dnsChecks.map(c => [c.id, c.severity, c.probe])).toEqual([
      ['spf', 'medium', { kind: 'dns', record: 'SPF' }],
      ['dmarc', 'medium', { kind: 'dns', record: 'DMARC' }],
      ['caa', 'info', { kind: 'dns', record: 'CAA' }],
    ]);
  });
});

describe('runDnsCheck spf', () => {
  it('passes when a TXT record starts with v=spf1', async () => {
    const fetchFn = dohFake({ TXT: ['"google-site-verification=abc"', '"v=spf1 include:_spf.google.com ~all"'] });
    expect(await runDnsCheck(check('spf'), 'ejemplo.com', fetchFn)).toEqual({ id: 'spf', status: 'pass' });
  });

  it('joins TXT records split in several quoted chunks', async () => {
    const fetchFn = dohFake({ TXT: ['"v=sp" "f1 -all"'] });
    expect(await runDnsCheck(check('spf'), 'ejemplo.com', fetchFn)).toEqual({ id: 'spf', status: 'pass' });
  });

  it('fails when no TXT record starts with v=spf1', async () => {
    const fetchFn = dohFake({ TXT: ['"google-site-verification=abc"', '"see v=spf1 elsewhere"'] });
    expect(await runDnsCheck(check('spf'), 'ejemplo.com', fetchFn)).toEqual({ id: 'spf', status: 'fail' });
  });

  it('does not accept a version that only starts with v=spf1', async () => {
    const fetchFn = dohFake({ TXT: ['"v=spf10 include:_spf.google.com ~all"'] });
    expect(await runDnsCheck(check('spf'), 'ejemplo.com', fetchFn)).toEqual({ id: 'spf', status: 'fail' });
  });

  it('accepts a bare v=spf1 and ignores its case', async () => {
    expect(await runDnsCheck(check('spf'), 'ejemplo.com', dohFake({ TXT: ['"v=spf1"'] })))
      .toEqual({ id: 'spf', status: 'pass' });
    expect(await runDnsCheck(check('spf'), 'ejemplo.com', dohFake({ TXT: ['"V=SPF1 -all"'] })))
      .toEqual({ id: 'spf', status: 'pass' });
  });

  it('fails when the host has no TXT records', async () => {
    expect(await runDnsCheck(check('spf'), 'ejemplo.com', dohFake({}))).toEqual({ id: 'spf', status: 'fail' });
  });

  it('queries the apex when the host starts with www', async () => {
    const { fetchFn, queries } = recordingFake(dohFake({}, { 'ejemplo.com': { TXT: ['"v=spf1 -all"'] } }));
    expect(await runDnsCheck(check('spf'), 'www.ejemplo.com', fetchFn)).toEqual({ id: 'spf', status: 'pass' });
    expect(queries).toEqual(['ejemplo.com TXT']);
  });
});

describe('runDnsCheck dmarc', () => {
  it('looks up _dmarc on the host, then on each parent down to two labels', async () => {
    const { fetchFn, queries } = recordingFake(dohFake({}));
    expect(await runDnsCheck(check('dmarc'), 'a.api.ejemplo.com', fetchFn)).toEqual({ id: 'dmarc', status: 'fail' });
    expect(queries).toEqual(['_dmarc.a.api.ejemplo.com TXT', '_dmarc.api.ejemplo.com TXT', '_dmarc.ejemplo.com TXT']);
  });

  it('passes with the parent record as subject when only the parent has one', async () => {
    const { fetchFn, queries } = recordingFake(dohFake({}, {
      '_dmarc.ejemplo.com': { TXT: ['"v=DMARC1; p=reject"'] },
    }));
    expect(await runDnsCheck(check('dmarc'), 'api.ejemplo.com', fetchFn))
      .toEqual({ id: 'dmarc', status: 'pass', subject: '_dmarc.ejemplo.com' });
    expect(queries).toEqual(['_dmarc.api.ejemplo.com TXT', '_dmarc.ejemplo.com TXT']);
  });

  it('stops at the first name that has a record', async () => {
    const { fetchFn, queries } = recordingFake(dohFake({}, {
      '_dmarc.api.ejemplo.com': { TXT: ['"v=DMARC1; p=none"'] },
      '_dmarc.ejemplo.com': { TXT: ['"v=DMARC1; p=reject"'] },
    }));
    expect(await runDnsCheck(check('dmarc'), 'api.ejemplo.com', fetchFn))
      .toEqual({ id: 'dmarc', status: 'pass', subject: '_dmarc.api.ejemplo.com' });
    expect(queries).toEqual(['_dmarc.api.ejemplo.com TXT']);
  });

  it('climbs at most four names on a deep host', async () => {
    const { fetchFn, queries } = recordingFake(dohFake({}));
    expect(await runDnsCheck(check('dmarc'), 'a.b.c.d.e.ejemplo.com', fetchFn)).toEqual({ id: 'dmarc', status: 'fail' });
    expect(queries).toEqual([
      '_dmarc.a.b.c.d.e.ejemplo.com TXT',
      '_dmarc.b.c.d.e.ejemplo.com TXT',
      '_dmarc.c.d.e.ejemplo.com TXT',
      '_dmarc.d.e.ejemplo.com TXT',
    ]);
  });

  it('does not accept a lowercase dmarc version', async () => {
    const fetchFn = dohFake({}, { '_dmarc.ejemplo.com': { TXT: ['"v=dmarc1; p=reject"'] } });
    expect(await runDnsCheck(check('dmarc'), 'ejemplo.com', fetchFn)).toEqual({ id: 'dmarc', status: 'fail' });
  });

  it('does not accept a version that only starts with v=DMARC1', async () => {
    const fetchFn = dohFake({}, { '_dmarc.ejemplo.com': { TXT: ['"v=DMARC10; p=reject"'] } });
    expect(await runDnsCheck(check('dmarc'), 'ejemplo.com', fetchFn)).toEqual({ id: 'dmarc', status: 'fail' });
  });

  it('accepts v=DMARC1 followed by a space or nothing', async () => {
    for (const record of ['"v=DMARC1 ; p=none"', '"v=DMARC1"']) {
      const fetchFn = dohFake({}, { '_dmarc.ejemplo.com': { TXT: [record] } });
      expect(await runDnsCheck(check('dmarc'), 'ejemplo.com', fetchFn))
        .toEqual({ id: 'dmarc', status: 'pass', subject: '_dmarc.ejemplo.com' });
    }
  });

  it('ignores TXT records that are not DMARC', async () => {
    const fetchFn = dohFake({}, { '_dmarc.ejemplo.com': { TXT: ['"v=spf1 -all"'] } });
    expect(await runDnsCheck(check('dmarc'), 'ejemplo.com', fetchFn)).toEqual({ id: 'dmarc', status: 'fail' });
  });
});

describe('runDnsCheck caa', () => {
  it('passes when the host has a CAA record', async () => {
    const fetchFn = dohFake({ CAA: ['0 issue "letsencrypt.org"'] });
    expect(await runDnsCheck(check('caa'), 'ejemplo.com', fetchFn)).toEqual({ id: 'caa', status: 'pass' });
  });

  it('passes when a parent domain has a CAA record', async () => {
    const fetchFn = dohFake({}, { 'ejemplo.com': { CAA: ['0 issue "letsencrypt.org"'] } });
    expect(await runDnsCheck(check('caa'), 'api.ejemplo.com', fetchFn)).toEqual({ id: 'caa', status: 'pass' });
  });

  it('climbs at most four names on a deep host', async () => {
    const { fetchFn, queries } = recordingFake(dohFake({}));
    expect(await runDnsCheck(check('caa'), 'a.b.c.d.e.ejemplo.com', fetchFn)).toEqual({ id: 'caa', status: 'fail' });
    expect(queries).toEqual([
      'a.b.c.d.e.ejemplo.com CAA',
      'b.c.d.e.ejemplo.com CAA',
      'c.d.e.ejemplo.com CAA',
      'd.e.ejemplo.com CAA',
    ]);
  });

  it('fails when no CAA record exists', async () => {
    expect(await runDnsCheck(check('caa'), 'ejemplo.com', dohFake({}))).toEqual({ id: 'caa', status: 'fail' });
  });
});

describe('runDnsCheck failures', () => {
  afterEach(() => vi.useRealTimers());

  it('aborts a DoH request after the probe timeout and returns unknown with reason timeout', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fetchFn = ((_input: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    }) as typeof fetch;
    const pending = runDnsCheck(check('dmarc'), 'ejemplo.com', fetchFn);
    expect(signal).toBeInstanceOf(AbortSignal);
    await vi.advanceTimersByTimeAsync(PROBE_TIMEOUT_MS - 1);
    expect(signal!.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toEqual({ id: 'dmarc', status: 'unknown', reason: 'timeout' });
    expect(signal!.aborted).toBe(true);
  });

  it('returns unknown when DoH answers with an error status', async () => {
    const fetchFn = (async () => new Response('oops', { status: 502 })) as typeof fetch;
    expect(await runDnsCheck(check('spf'), 'ejemplo.com', fetchFn))
      .toEqual({ id: 'spf', status: 'unknown', reason: 'ambiguous' });
  });

  it('returns unknown when the DoH request throws', async () => {
    const fetchFn = (async () => { throw new Error('network down'); }) as typeof fetch;
    expect(await runDnsCheck(check('dmarc'), 'ejemplo.com', fetchFn))
      .toEqual({ id: 'dmarc', status: 'unknown', reason: 'ambiguous' });
  });

  it('returns unknown when the resolver reports a server failure', async () => {
    const fetchFn = (async () => new Response(JSON.stringify({ Status: 2 }))) as typeof fetch;
    expect(await runDnsCheck(check('caa'), 'ejemplo.com', fetchFn))
      .toEqual({ id: 'caa', status: 'unknown', reason: 'ambiguous' });
  });

  it('treats NXDOMAIN as no record', async () => {
    const fetchFn = (async () => new Response(JSON.stringify({ Status: 3 }))) as typeof fetch;
    expect(await runDnsCheck(check('spf'), 'ejemplo.com', fetchFn)).toEqual({ id: 'spf', status: 'fail' });
  });
});
