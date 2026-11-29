import { describe, expect, it } from 'vitest';
import { getCheck } from '../../src/catalog';
import { hashText, type Fetched } from '../../src/engine/fetcher';
import { evaluate, maskEvidence } from '../../src/engine/match';
import type { Check } from '../../src/shared/types';

const envFile = getCheck('env-file')!;

const text = { es: 'x', en: 'x' };
const hsts: Check = {
  id: 'hsts', name: text, section: 'security', stacks: ['*'], severity: 'medium',
  probe: { kind: 'header' },
  match: { failWhen: 'no-match', header: { name: 'strict-transport-security' } },
  title: text, why: text, fix: { generic: text },
};

function res(status: number, body: string, headers: Record<string, string> = {}): Fetched {
  return { status, headers: new Headers(headers), body, hash: hashText(body) };
}

const ctx = { base: { status: 404, hash: 'aaaa' }, homeStatus: 200 };

describe('evaluate', () => {
  it('fails on real content', () => expect(evaluate(envFile, res(200, 'DB_PASSWORD=hunter2\nAPP_KEY=x'), ctx))
    .toMatchObject({ id: 'env-file', status: 'fail', evidence: 'DB_PASSWORD=••••' }));

  it('a 200 with HTML is not a finding', () => expect(evaluate(envFile, res(200, '<!doctype html><html>'), ctx).status).toBe('pass'));

  it('a text/html content-type is not a finding', () =>
    expect(evaluate(envFile, res(200, 'APP=1', { 'content-type': 'text/html; charset=utf-8' }), ctx).status).toBe('pass'));

  it('HTML detection ignores leading whitespace and case', () =>
    expect(evaluate(envFile, res(200, '\n  <HTML>\nA=1'), ctx).status).toBe('pass'));

  it('a 404 passes', () => expect(evaluate(envFile, res(404, 'no'), ctx).status).toBe('pass'));

  it('equal to the baseline passes', () => {
    const r = res(200, 'APP=1');
    expect(evaluate(envFile, r, { base: { status: 200, hash: r.hash }, homeStatus: 200 }).status).toBe('pass');
  });

  it('equal to a non-blocked baseline fails a no-match check', () => {
    const check: Check = { ...envFile, probe: { kind: 'http', path: '/security.txt' }, match: { failWhen: 'no-match', bodyRegex: 'Contact:' } };
    const r = res(200, 'Contact: x');
    expect(evaluate(check, r, { base: { status: 200, hash: r.hash }, homeStatus: 200 }).status).toBe('fail');
  });

  it('a blocked baseline gives unknown', () => {
    const r = res(403, 'denied');
    expect(evaluate(envFile, r, { base: { status: 403, hash: r.hash }, homeStatus: 200 }))
      .toMatchObject({ status: 'unknown', reason: 'blocked' });
  });

  it('a blocked baseline with the same status but a different body gives unknown', () =>
    expect(evaluate(envFile, res(403, 'challenge token 2'), { base: { status: 403, hash: hashText('challenge token 1') }, homeStatus: 200 }))
      .toMatchObject({ status: 'unknown', reason: 'blocked' }));

  it('a 429 gives unknown even with a 404 baseline', () =>
    expect(evaluate(envFile, res(429, 'slow down'), ctx)).toMatchObject({ status: 'unknown', reason: 'blocked' }));

  it('a 503 gives unknown even with a 404 baseline', () =>
    expect(evaluate(envFile, res(503, 'challenge'), ctx)).toMatchObject({ status: 'unknown', reason: 'blocked' }));

  it.each([500, 502, 504, 520, 522])('a %i is unreadable for both match and no-match checks', status => {
    const noMatch: Check = { ...envFile, probe: { kind: 'http', path: '/.well-known/security.txt' }, match: { failWhen: 'no-match', bodyRegex: 'Contact:' } };
    expect(evaluate(envFile, res(status, 'DB_PASSWORD=hunter2'), ctx)).toEqual({ id: 'env-file', status: 'unknown', reason: 'blocked' });
    expect(evaluate(noMatch, res(status, 'origin down'), ctx)).toEqual({ id: 'env-file', status: 'unknown', reason: 'blocked' });
    expect(evaluate(getCheck('https-redirect')!, res(status, ''), ctx)).toEqual({ id: 'https-redirect', status: 'unknown', reason: 'blocked' });
  });

  it('real content wins over a blocked baseline', () =>
    expect(evaluate(envFile, res(200, 'DB_PASSWORD=hunter2'), { base: { status: 403, hash: 'aaaa' }, homeStatus: 200 }))
      .toMatchObject({ status: 'fail', evidence: 'DB_PASSWORD=••••' }));

  it('a 403 on one path with a 404 baseline is a plain non-match', () =>
    expect(evaluate(envFile, res(403, 'denied'), ctx).status).toBe('pass'));

  it('a timeout gives unknown', () => expect(evaluate(envFile, { error: 'timeout' }, ctx)).toMatchObject({ status: 'unknown', reason: 'timeout' }));

  it('a network error gives unknown ambiguous', () =>
    expect(evaluate(envFile, { error: 'network' }, ctx)).toMatchObject({ status: 'unknown', reason: 'ambiguous' }));

  it('a check without a matcher gives unknown ambiguous', () => {
    const { match: _match, ...bare } = envFile;
    expect(evaluate(bare, res(200, 'A=1'), ctx)).toMatchObject({ id: 'env-file', status: 'unknown', reason: 'ambiguous' });
  });

  it('no-match inverts', () => expect(evaluate(hsts, res(200, '', {}), ctx).status).toBe('fail'));

  it('a present header passes a no-match check regardless of status', () =>
    expect(evaluate(hsts, res(301, '', { 'strict-transport-security': 'max-age=31536000' }), ctx).status).toBe('pass'));

  it('header checks ignore the baseline', () => {
    const r = res(200, '');
    expect(evaluate(hsts, r, { base: { status: 403, hash: r.hash }, homeStatus: 200 }).status).toBe('fail');
  });

  it('a header regex must match and its match is the evidence', () => {
    const server: Check = { ...hsts, id: 'server-version', match: { failWhen: 'match', header: { name: 'server', regex: '\\d+\\.\\d+' } } };
    expect(evaluate(server, res(200, '', { server: 'nginx' }), ctx).status).toBe('pass');
    expect(evaluate(server, res(200, '', { server: 'NGINX/1.18.0' }), ctx)).toMatchObject({ status: 'fail', evidence: '1.18' });
  });

  it('the status list replaces the 200 default', () => {
    const check: Check = { ...envFile, match: { failWhen: 'match', status: [206], bodyRegex: '^A=' } };
    expect(evaluate(check, res(200, 'A=1'), ctx).status).toBe('pass');
    expect(evaluate(check, res(206, 'A=1'), ctx).status).toBe('fail');
  });

  it('evidence is the masked line containing the match', () =>
    expect(evaluate(envFile, res(200, '# comment\nSTRIPE_SECRET=sk_live_abc'), ctx).evidence).toBe('STRIPE_SECRET=••••'));

  it('evidence comes from the matched line when the match starts with a newline', () => {
    const check: Check = { ...envFile, match: { failWhen: 'match', bodyRegex: '\\nSECRET=' } };
    expect(evaluate(check, res(200, 'NAME=a\nSECRET=b'), ctx).evidence).toBe('SECRET=••••');
    expect(evaluate(check, res(200, '\nSECRET=b'), ctx).evidence).toBe('SECRET=••••');
  });

  it('a pass carries no evidence', () => expect(evaluate(envFile, res(404, 'A=1'), ctx).evidence).toBeUndefined());

  it('noEvidence drops the evidence of a failure', () => {
    const check: Check = { ...envFile, match: { failWhen: 'match', bodyRegex: '^PK', noEvidence: true } };
    expect(evaluate(check, res(200, 'PKsecretvalue'), ctx)).toEqual({ id: 'env-file', status: 'fail' });
  });
});

describe('evaluate with a capture group as evidence', () => {
  const page: Check = { ...hsts, match: { failWhen: 'match', bodyRegex: '<form action="http://([a-z.]+)', evidenceGroup: true } };

  it('reports only the captured text, unmasked', () =>
    expect(evaluate(page, res(200, '<p>x</p>\n<form action="http://shop.example/pay?k=v">'), ctx))
      .toEqual({ id: 'hsts', status: 'fail', evidence: 'shop.example' }));

  it('passes when the pattern is absent', () =>
    expect(evaluate(page, res(200, '<form action="https://shop.example/">'), ctx)).toEqual({ id: 'hsts', status: 'pass' }));
});

describe('evaluate with several headers', () => {
  const headerCheck = (match: Check['match']): Check => ({ ...hsts, id: 'h', match });
  const withHeaders = (pairs: [string, string][]): Fetched => ({ status: 200, headers: new Headers(pairs), body: '', hash: '' });

  it('a header list matches only when every header holds', () => {
    const check = headerCheck({ failWhen: 'match', header: [
      { name: 'access-control-allow-origin', regex: '^https://a\\.test$' },
      { name: 'access-control-allow-credentials', regex: '^true$' },
    ] });
    expect(evaluate(check, withHeaders([['access-control-allow-origin', 'https://a.test']]), ctx).status).toBe('pass');
    expect(evaluate(check, withHeaders([
      ['access-control-allow-origin', 'https://a.test'], ['access-control-allow-credentials', 'true'],
    ]), ctx)).toEqual({ id: 'h', status: 'fail', evidence: 'https://a.test' });
  });

  it('anyHeader holds when at least one header holds', () => {
    const check = headerCheck({ failWhen: 'no-match', anyHeader: [
      { name: 'x-frame-options' },
      { name: 'content-security-policy', regex: 'frame-ancestors' },
    ] });
    expect(evaluate(check, withHeaders([]), ctx).status).toBe('fail');
    expect(evaluate(check, withHeaders([['content-security-policy', "default-src 'self'"]]), ctx).status).toBe('fail');
    expect(evaluate(check, withHeaders([['content-security-policy', "frame-ancestors 'none'"]]), ctx).status).toBe('pass');
    expect(evaluate(check, withHeaders([['x-frame-options', 'DENY']]), ctx).status).toBe('pass');
  });

  it('anyHeader evidence comes from the header that holds', () => {
    const check = headerCheck({ failWhen: 'match', anyHeader: [
      { name: 'server', regex: '\\d+\\.\\d+' },
      { name: 'x-powered-by', regex: '\\d+\\.\\d+' },
    ] });
    expect(evaluate(check, withHeaders([['server', 'nginx'], ['x-powered-by', 'PHP/8.1']]), ctx))
      .toEqual({ id: 'h', status: 'fail', evidence: '8.1' });
  });

  it('a header-only http check ignores a body equal to the baseline', () => {
    const cors: Check = { ...envFile, id: 'cors', probe: { kind: 'http', path: '/' },
      match: { failWhen: 'match', header: { name: 'access-control-allow-credentials', regex: '^true$' } } };
    const r = res(200, '<div id="app"></div>', { 'access-control-allow-credentials': 'true' });
    expect(evaluate(cors, r, { base: { status: 200, hash: r.hash }, homeStatus: 200 }).status).toBe('fail');
  });

  it('a header-only no-match http check passes on a response equal to the baseline', () => {
    const redirect: Check = { ...envFile, id: 'redirect', probe: { kind: 'http', path: '/', scheme: 'http' },
      match: { failWhen: 'no-match', status: [301], header: { name: 'location', regex: '^https://' } } };
    const r = res(301, '', { location: 'https://a.test/' });
    expect(evaluate(redirect, r, { base: { status: 301, hash: r.hash }, homeStatus: 200 }).status).toBe('pass');
  });

  it('a set-cookie regex is tested against each cookie on its own', () => {
    const check = headerCheck({ failWhen: 'match', header: { name: 'set-cookie', regex: '^b(?=\\=)' } });
    expect(evaluate(check, withHeaders([['set-cookie', 'a=1'], ['set-cookie', 'b=2']]), ctx))
      .toEqual({ id: 'h', status: 'fail', evidence: 'b' });
    expect(evaluate(check, withHeaders([['set-cookie', 'a=1; b=2']]), ctx).status).toBe('pass');
    expect(evaluate(check, withHeaders([]), ctx).status).toBe('pass');
  });
});

describe('maskEvidence', () => {
  it('never includes the value', () => expect(maskEvidence('STRIPE_SECRET=sk_live_abc123')).toBe('STRIPE_SECRET=••••'));

  it('masks after the first colon', () => expect(maskEvidence('ref: refs/heads/main')).toBe('ref:••••'));

  it('masks after the first separator only', () => expect(maskEvidence('URL=https://a:b@host')).toBe('URL=••••'));

  it('keeps only the first line', () => expect(maskEvidence('MARKER\nSECRET=x')).toBe('MARKER'));

  it('truncates to 80 characters', () => expect(maskEvidence('x'.repeat(200))).toBe('x'.repeat(80)));

  it('never leaks a value when the key is long', () => {
    const out = maskEvidence(`${'K'.repeat(90)}=secretvalue`);
    expect(out.length).toBeLessThanOrEqual(80);
    expect(out).not.toContain('secret');
  });
});
