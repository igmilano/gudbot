import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CATALOG, getCheck } from '../../src/catalog';
import { hashText, probeFetch, type Fetched } from '../../src/engine/fetcher';
import { evaluate } from '../../src/engine/match';
import { runBatch, runHeaderChecks, type RunCtx } from '../../src/engine/run';
import type { Check, CheckResult } from '../../src/shared/types';
import { startFixture, type Variant } from '../fixtures/site';
import { fixtureCtx } from '../helpers/scan';

const VARIANTS: Variant[] = ['vulnerable', 'safe', 'catchall', 'catchall-nonce', 'catchall-cors', 'blocked'];
const SECRETS = ['hunter2', 'sk_live_'];

const sites = new Map<Variant, { ctx: RunCtx; close(): Promise<void> }>();

beforeAll(async () => {
  for (const variant of VARIANTS) {
    const site = await startFixture(variant);
    sites.set(variant, { ctx: await fixtureCtx(site.origin), close: site.close });
  }
});

afterAll(async () => {
  for (const site of sites.values()) await site.close();
});

function ctxOf(variant: Variant): RunCtx {
  return sites.get(variant)!.ctx;
}

async function run(check: Check, variant: Variant): Promise<CheckResult> {
  const [result] = await runBatch([check.id], ctxOf(variant), fetch);
  return result;
}

async function home(variant: Variant): Promise<Fetched> {
  const got = await probeFetch(`${ctxOf(variant).origin}/`, {}, fetch);
  if ('error' in got) throw new Error(`fixture ${variant} did not answer`);
  return got;
}

const http = CATALOG.filter(c => c.probe.kind === 'http' && c.section === 'security' && !c.probe.scheme);

describe.each(http)('$id', check => {
  it('fails on the vulnerable site', async () => expect((await run(check, 'vulnerable')).status).toBe('fail'));

  it('passes on the safe site', async () => expect((await run(check, 'safe')).status).toBe('pass'));

  it.runIf(check.match?.failWhen === 'match')('is not a false positive when everything answers 200',
    async () => expect((await run(check, 'catchall')).status).not.toBe('fail'));

  it.runIf(check.match?.failWhen === 'match')('is not a false positive when everything answers 200 with a changing body',
    async () => expect((await run(check, 'catchall-nonce')).status).not.toBe('fail'));

  it('stays unverified when everything answers 403', async () => expect((await run(check, 'blocked')).status).toBe('unknown'));
});

describe('header checks', () => {
  it('all fail on the vulnerable home', async () => {
    const results = runHeaderChecks([], 'example.com', await home('vulnerable'));
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) expect(result, result.id).toMatchObject({ status: 'fail' });
  });

  it('all pass on the safe home', async () => {
    const results = runHeaderChecks([], 'example.com', await home('safe'));
    expect(results.length).toBeGreaterThan(0);
    for (const result of results) expect(result, result.id).toMatchObject({ status: 'pass' });
  });
});

it('the nonce catch-all answers every request with a different body', async () => {
  const [a, b] = [await home('catchall-nonce'), await home('catchall-nonce')];
  expect(a.status).toBe(200);
  expect(a.hash).not.toBe(b.hash);
});

it('cors-wildcard fails on a catch-all site that reflects any origin with credentials', async () =>
  expect((await run(getCheck('cors-wildcard')!, 'catchall-cors')).status).toBe('fail'));

describe('single check rules', () => {
  const ctx = { base: { status: 404, hash: '' }, homeStatus: 200 };
  const got = (body: string, headers: Record<string, string> = {}): Fetched => ({ status: 200, headers: new Headers(headers), body, hash: hashText(body) });
  const statusOf = (id: string, fetched: Fetched) => evaluate(getCheck(id)!, fetched, ctx).status;

  it('git-head also matches a detached HEAD', () => {
    expect(statusOf('git-head', got('0123456789abcdef0123456789abcdef01234567\n'))).toBe('fail');
    expect(statusOf('git-head', got('hello\n0123456789abcdef0123456789abcdef01234567\n'))).toBe('pass');
  });

  it('hsts with max-age=0 does not pass', () => {
    expect(statusOf('hsts', got('', { 'strict-transport-security': 'max-age=0' }))).toBe('fail');
    expect(statusOf('hsts', got('', { 'strict-transport-security': 'max-age=31536000' }))).toBe('pass');
  });

  it('security-txt accepts a lowercase contact field', () =>
    expect(statusOf('security-txt', got('contact: mailto:security@example.com\n'))).toBe('pass'));

  it('env checks match export lines', () =>
    expect(evaluate(getCheck('env-file')!, got('export DB_PASSWORD=hunter2\n'), ctx)).toEqual({ id: 'env-file', status: 'fail', evidence: 'export DB_PASSWORD=••••' }));

  it('binary backups carry no evidence', async () => {
    for (const id of ['backup-zip', 'ds-store']) expect(await run(getCheck(id)!, 'vulnerable')).toEqual({ id, status: 'fail' });
  });
});

describe('https-redirect', () => {
  const check = getCheck('https-redirect')!;
  const ctx: RunCtx = { origin: 'https://ejemplo.com', host: 'ejemplo.com', base: { status: 404, hash: hashText('Not found') }, homeStatus: 200 };

  async function answer(response: () => Response): Promise<{ result: CheckResult; urls: string[] }> {
    const urls: string[] = [];
    const fakeFetch = (async (input: RequestInfo | URL) => {
      urls.push(String(input));
      return response();
    }) as typeof fetch;
    const [result] = await runBatch([check.id], ctx, fakeFetch);
    return { result, urls };
  }

  it('a 301 to https passes, a 200 over http fails', async () => {
    const redirected = await answer(() => new Response(null, { status: 301, headers: { location: 'https://ejemplo.com/' } }));
    expect(redirected.urls).toEqual(['http://ejemplo.com/']);
    expect(redirected.result.status).toBe('pass');

    const served = await answer(() => new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    expect(served.result.status).toBe('fail');
  });

  it('accepts 302, 307 and 308 to https', async () => {
    for (const status of [302, 307, 308]) {
      const { result } = await answer(() => new Response(null, { status, headers: { location: 'https://ejemplo.com/' } }));
      expect(result.status, String(status)).toBe('pass');
    }
  });

  it('passes when the baseline is an identical redirect', async () => {
    const [result] = await runBatch([check.id], { ...ctx, base: { status: 301, hash: hashText('') } },
      (async () => new Response(null, { status: 301, headers: { location: 'https://ejemplo.com/' } })) as typeof fetch);
    expect(result.status).toBe('pass');
  });

  it('a redirect that stays on http fails', async () => {
    const { result } = await answer(() => new Response(null, { status: 301, headers: { location: 'http://www.ejemplo.com/' } }));
    expect(result.status).toBe('fail');
  });
});

describe('cookie-flags', () => {
  const check = getCheck('cookie-flags')!;
  const ctx = { base: { status: 0, hash: '' }, homeStatus: 200 };
  const withCookies = (...cookies: string[]): Fetched =>
    ({ status: 200, headers: new Headers(cookies.map(c => ['set-cookie', c])), body: '', hash: '' });

  it('passes with Secure and HttpOnly', () =>
    expect(evaluate(check, withCookies('sid=abc; Path=/; Secure; HttpOnly; SameSite=Lax'), ctx).status).toBe('pass'));

  it('passes with no cookies', () => expect(evaluate(check, withCookies(), ctx).status).toBe('pass'));

  it('fails without Secure and shows only the cookie name', () =>
    expect(evaluate(check, withCookies('sid=sk_live_FAKE; Path=/; HttpOnly'), ctx)).toEqual({ id: 'cookie-flags', status: 'fail', evidence: 'sid' }));

  it('fails without HttpOnly', () =>
    expect(evaluate(check, withCookies('sid=abc; Secure'), ctx)).toEqual({ id: 'cookie-flags', status: 'fail', evidence: 'sid' }));

  it('lets csrf and xsrf cookies skip HttpOnly but not Secure', () => {
    expect(evaluate(check, withCookies('XSRF-TOKEN=abc; Path=/; Secure', 'csrftoken=abc; Secure'), ctx).status).toBe('pass');
    expect(evaluate(check, withCookies('XSRF-TOKEN=abc; Path=/'), ctx)).toEqual({ id: 'cookie-flags', status: 'fail', evidence: 'XSRF-TOKEN' });
  });

  it('does not take a path named secure for the Secure flag', () =>
    expect(evaluate(check, withCookies('sid=abc; Path=/secure; HttpOnly'), ctx).status).toBe('fail'));

  it('never reports a nameless cookie, whose only text is its value', () =>
    expect(evaluate(check, withCookies('SECRETTOKENVALUE123; Path=/'), ctx).status).toBe('pass'));

  it('flags any cookie without Secure, whatever its name', () =>
    expect(evaluate(check, withCookies('lang=es; Path=/; HttpOnly'), ctx)).toEqual({ id: 'cookie-flags', status: 'fail', evidence: 'lang' }));

  it('asks HttpOnly only of cookies named like a session or credential', () => {
    for (const cookie of ['lang=es; Secure', 'theme=dark; Path=/; Secure', 'cart_count=2; Secure'])
      expect(evaluate(check, withCookies(cookie), ctx).status, cookie).toBe('pass');
    for (const [cookie, name] of [
      ['shop_session=x; Secure', 'shop_session'], ['PHPSESSID=x; Secure', 'PHPSESSID'], ['connect.sid=x; Secure', 'connect.sid'],
      ['Auth=x; Secure', 'Auth'], ['refresh_token=x; Secure', 'refresh_token'], ['JWT=x; Secure', 'JWT'],
    ]) expect(evaluate(check, withCookies(cookie), ctx), cookie).toEqual({ id: 'cookie-flags', status: 'fail', evidence: name });
  });

  it('ignores cookies the site is deleting, by Max-Age or a 1970 Expires', () => {
    for (const cookie of [
      'sid=; Path=/; Max-Age=0', 'sid=deleted; max-age=-1; Path=/', 'sid=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/',
    ]) expect(evaluate(check, withCookies(cookie), ctx).status, cookie).toBe('pass');
    for (const cookie of ['sid=abc; Max-Age=3600; HttpOnly', 'sid=abc; Max-Age=0600; HttpOnly', 'sid=abc; Expires=Fri, 01 Jan 2027 00:00:00 GMT; HttpOnly'])
      expect(evaluate(check, withCookies(cookie), ctx), cookie).toEqual({ id: 'cookie-flags', status: 'fail', evidence: 'sid' });
  });

  it('is named plainly as cookies', () => expect(check.name).toEqual({ es: 'Cookies', en: 'Cookies' }));

  it('reports the first bad cookie among several', () =>
    expect(evaluate(check, withCookies('ok=1; Secure; HttpOnly', 'bad=2; HttpOnly'), ctx).evidence).toBe('bad'));
});

describe('frame-ancestors', () => {
  const check = getCheck('frame-ancestors')!;
  const ctx = { base: { status: 0, hash: '' }, homeStatus: 200 };
  const withHeaders = (headers: Record<string, string>): Fetched => ({ status: 200, headers: new Headers(headers), body: '', hash: '' });

  it('passes with X-Frame-Options DENY or SAMEORIGIN in any case', () => {
    for (const value of ['DENY', 'SAMEORIGIN', 'sameorigin', ' deny '])
      expect(evaluate(check, withHeaders({ 'x-frame-options': value }), ctx).status, value).toBe('pass');
  });

  it('fails with any other X-Frame-Options value', () => {
    for (const value of ['ALLOWALL', 'ALLOW-FROM https://otro.com', '', 'DENY, ALLOWALL'])
      expect(evaluate(check, withHeaders({ 'x-frame-options': value }), ctx).status, value).toBe('fail');
  });

  it('still passes with a CSP frame-ancestors directive', () =>
    expect(evaluate(check, withHeaders({ 'x-frame-options': 'ALLOWALL', 'content-security-policy': "frame-ancestors 'self'" }), ctx).status).toBe('pass'));
});

describe('csp fix', () => {
  const check = getCheck('csp')!;

  it('explains both steps and names the enforcing header for step 2', () => {
    for (const lang of ['es', 'en'] as const) {
      const text = check.fix.generic[lang];
      expect(text).toContain('Content-Security-Policy-Report-Only');
      expect(text.replace(/Content-Security-Policy-Report-Only/g, '')).toContain('Content-Security-Policy');
      expect(text).toMatch(lang === 'es' ? /Paso 1.*Paso 2/s : /Step 1.*Step 2/s);
    }
  });

  it('keeps the snippets in Report-Only, labelled as step 1', () => {
    for (const server of ['nginx', 'apache', 'caddy'] as const) {
      expect(check.fix[server]).toContain('Content-Security-Policy-Report-Only');
      expect(check.fix[server]).toMatch(/^# Step 1 \/ Paso 1/);
    }
  });
});

describe('page checks', () => {
  const ctx = { base: { status: 0, hash: '' }, homeStatus: 200 };
  const page = (body: string): Fetched => ({ status: 200, headers: new Headers({ 'content-type': 'text/html' }), body, hash: '' });
  const result = (id: string, body: string) => evaluate(getCheck(id)!, page(body), ctx);

  it('spots the Vite dev client, also under a base path', () => {
    for (const body of ['<script type="module" src="/@vite/client"></script>', "<script type=module src='/app/@vite/client'></script>"])
      expect(result('vite-dev-server', body), body).toEqual({ id: 'vite-dev-server', status: 'fail', evidence: '/@vite/client' });
    expect(result('vite-dev-server', '<p>Run vite and open /@vite/client to debug.</p>').status).toBe('pass');
  });

  it('spots a form posting over http and shows only its host', () => {
    expect(result('form-over-http', '<form class="x" method=post ACTION=http://pay.example.com:8080/charge?id=1>'))
      .toEqual({ id: 'form-over-http', status: 'fail', evidence: 'pay.example.com' });
    for (const body of ['<form action="https://pay.example.com/">', '<form action="/login">', '<a href="http://old.example.com/">old</a>'])
      expect(result('form-over-http', body).status, body).toBe('pass');
  });

  it('spots a script from a hijacked CDN, however its address is written', () => {
    for (const [body, host] of [
      ['<script src="https://cdn.polyfill.io/v3/polyfill.min.js"></script>', 'cdn.polyfill.io'],
      ["<SCRIPT defer SRC='//cdn.bootcdn.net/ajax/libs/jquery.js'>", 'cdn.bootcdn.net'],
      ['<script src=http://staticfile.org/x.js>', 'staticfile.org'],
    ]) expect(result('hijacked-cdn', body), body).toEqual({ id: 'hijacked-cdn', status: 'fail', evidence: host });
    for (const body of [
      '<script src="https://cdnjs.cloudflare.com/polyfill/v3/polyfill.min.js"></script>',
      '<script src="https://polyfill.io.example.com/x.js"></script>',
      '<a href="https://polyfill.io/">polyfill.io</a>',
    ]) expect(result('hijacked-cdn', body).status, body).toBe('pass');
  });
});

describe('version-leak', () => {
  const check = getCheck('version-leak')!;
  const ctx = { base: { status: 0, hash: '' }, homeStatus: 200 };
  const withHeaders = (headers: Record<string, string>): Fetched => ({ status: 200, headers: new Headers(headers), body: '', hash: '' });

  it('fails on a version in Server or X-Powered-By', () => {
    expect(evaluate(check, withHeaders({ server: 'Apache/2.4.41 (Ubuntu)' }), ctx)).toMatchObject({ status: 'fail', evidence: 'Apache/2.4.41' });
    expect(evaluate(check, withHeaders({ server: 'cloudflare', 'x-powered-by': 'PHP/8.1.2' }), ctx)).toMatchObject({ status: 'fail', evidence: 'PHP/8.1.2' });
  });

  it('passes on bare product names', () =>
    expect(evaluate(check, withHeaders({ server: 'nginx', 'x-powered-by': 'Express' }), ctx).status).toBe('pass'));

  it('does not read a cache node id as a version', () =>
    expect(evaluate(check, withHeaders({ server: 'ECS (dcb/7EC9)' }), ctx).status).toBe('pass'));
});

it('evidence never contains the fixture secret values', async () => {
  const results = [
    ...await runBatch(http.map(c => c.id), ctxOf('vulnerable'), fetch),
    ...runHeaderChecks([], 'example.com', await home('vulnerable')),
  ];
  const failed = results.filter(r => r.status === 'fail');
  expect(failed.length).toBe(results.length);
  for (const result of failed) for (const secret of SECRETS) expect(result.evidence ?? '', result.id).not.toContain(secret);
});
