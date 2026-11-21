import { describe, expect, it } from 'vitest';
import { isPublicIp, normalizeHost, resolvePublic, sameSite } from '../../src/engine/guard';
import { dohFake } from '../helpers/doh';

describe('normalizeHost', () => {
  it.each([
    ['ejemplo.com', 'ejemplo.com'], ['https://Ejemplo.COM/login?x=1', 'ejemplo.com'],
    ['  ejemplo.com. ', 'ejemplo.com'], ['api.ejemplo.com', 'api.ejemplo.com'], ['münchen.de', 'xn--mnchen-3ya.de'],
  ])('normalizes %s', (i, o) => expect(normalizeHost(i)).toEqual({ ok: true, host: o }));

  it.each([
    '', 'localhost', '10.0.0.1', '[::1]', 'ejemplo.com:8080', 'ejemplo', 'a b.com', 'http://user:pw@ejemplo.com',
    'ejemplo.com:443', 'http://ejemplo.com:80', 'https://ejemplo.com:443/x', 'ejemplo.com:',
    '1.1.1.1', 'https://[2606:4700::1111]/', '0x7f.0.0.1', 'ftp://ejemplo.com', 'a..com', `${'a'.repeat(250)}.com`,
  ])('rejects %s', i => expect(normalizeHost(i)).toEqual({ ok: false, error: 'invalid_host' }));
});

describe('isPublicIp', () => {
  it.each([
    '10.1.2.3', '127.0.0.1', '169.254.169.254', '172.16.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fc00::1', '::ffff:10.0.0.1',
    '192.0.0.1', '192.0.2.1', '198.19.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '255.255.255.255',
    '::', '::ffff:a00:1', '64:ff9b::a00:1', 'febf::1', 'fdff::1', 'ff02::1', '2001:db8::1',
    '::ffff:0:a00:1', '::ffff:0:101:101', '2002:101:101::1', '64:ff9b:1::101:101', '2001:0:a00:1::', '2001::101:101',
    '100::1', '192.88.99.1',
  ])('private %s', ip => expect(isPublicIp(ip)).toBe(false));

  it.each(['1.1.1.1', '93.184.216.34', '2606:4700::1111', '::ffff:1.1.1.1', '172.32.0.1', '100.128.0.1', '2001:4860::8888', '100:0:0:1::1', '192.88.100.1'])
    ('public %s', ip => expect(isPublicIp(ip)).toBe(true));

  it.each(['', 'nope', '1.1.1', '1.1.1.256', '01.1.1.1', '1::2::3', '12345::1', '1:2:3:4:5:6:7:8:9', 'fe80::1%eth0'])
    ('malformed %s', ip => expect(isPublicIp(ip)).toBe(false));
});

it('sameSite', () => {
  expect(sameSite('ejemplo.com', 'www.ejemplo.com')).toBe(true);
  expect(sameSite('ejemplo.com', 'otro.com')).toBe(false);
});

describe('resolvePublic', () => {
  it('rejects when any record is private', async () =>
    expect(await resolvePublic('x.com', dohFake({ A: ['1.1.1.1', '10.0.0.1'] }))).toEqual({ ok: false, error: 'private_host' }));

  it('rejects a private AAAA record', async () =>
    expect(await resolvePublic('x.com', dohFake({ A: ['1.1.1.1'], AAAA: ['fc00::1'] }))).toEqual({ ok: false, error: 'private_host' }));

  it('is unreachable without records', async () =>
    expect(await resolvePublic('x.com', dohFake({}))).toEqual({ ok: false, error: 'unreachable' }));

  it('accepts public records', async () =>
    expect(await resolvePublic('x.com', dohFake({ A: ['1.1.1.1'], AAAA: ['2606:4700::1111'] }))).toEqual({ ok: true }));

  it('queries the name from byName', async () =>
    expect(await resolvePublic('x.com', dohFake({}, { 'x.com': { A: ['1.1.1.1'] } }))).toEqual({ ok: true }));

  it('ignores non-address answers such as CNAME', async () => {
    const fake = (async () => new Response(JSON.stringify({
      Status: 0, Answer: [{ name: 'x.com', type: 5, data: 'internal.local.' }, { name: 'internal.local', type: 1, data: '1.1.1.1' }],
    }))) as typeof fetch;
    expect(await resolvePublic('x.com', fake)).toEqual({ ok: true });
  });

  it('is unreachable when DoH fails', async () => {
    const throwing = (async () => { throw new Error('network'); }) as typeof fetch;
    const failing = (async () => new Response('err', { status: 500 })) as typeof fetch;
    expect(await resolvePublic('x.com', throwing)).toEqual({ ok: false, error: 'unreachable' });
    expect(await resolvePublic('x.com', failing)).toEqual({ ok: false, error: 'unreachable' });
  });

  it('sends a dns-json query for A and AAAA', async () => {
    const seen: string[] = [];
    const accepts: (string | null)[] = [];
    const inner = dohFake({ A: ['1.1.1.1'] });
    const spy = (async (input: RequestInfo | URL, init?: RequestInit) => {
      accepts.push(new Headers(init?.headers).get('accept'));
      seen.push(String(input));
      return inner(input, init);
    }) as typeof fetch;
    await resolvePublic('x.com', spy);
    expect(accepts).toEqual(['application/dns-json', 'application/dns-json']);
    expect(seen.sort()).toEqual([
      'https://cloudflare-dns.com/dns-query?name=x.com&type=A',
      'https://cloudflare-dns.com/dns-query?name=x.com&type=AAAA',
    ]);
  });
});
