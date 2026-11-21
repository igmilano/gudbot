import { describe, expect, it } from 'vitest';
import { detectStacks, sameHostScripts } from '../../src/engine/fingerprint';
import type { Fetched } from '../../src/engine/fetcher';
import { MAX_PATH_LENGTH } from '../../src/shared/config';

function home(body = '', headers: [string, string][] = []): Fetched {
  return { status: 200, headers: new Headers(headers), body, hash: 'h' };
}

describe('detectStacks', () => {
  it.each<[string, Fetched, string[]]>([
    ['laravel_session cookie', home('', [['set-cookie', 'laravel_session=abc; path=/']]), ['laravel', 'php']],
    ['X-Powered-By PHP', home('', [['x-powered-by', 'PHP/8.2']]), ['php']],
    ['wp-content path', home('<link href="/wp-content/themes/x/style.css">'), ['php', 'wordpress']],
    ['WordPress meta generator', home('<meta name="generator" content="WordPress 6.4">'), ['php', 'wordpress']],
    ['/_next/ path', home('<script src="/_next/static/chunks/main.js"></script>'), ['next']],
    ['__NEXT_DATA__', home('<script id="__NEXT_DATA__" type="application/json">{}</script>'), ['next']],
    ['/@vite/ path', home('<script type="module" src="/@vite/client"></script>'), ['vite']],
    ['vite assets entry', home('<script type="module" crossorigin src="/assets/index-abc123.js"></script>'), ['vite']],
    ['vite assets entry with src first', home("<script src='/assets/index-abc.js' type=module></script>"), ['vite']],
    ['csrftoken cookie', home('', [['set-cookie', 'csrftoken=xyz; Path=/']]), ['django']],
    ['uvicorn server', home('', [['server', 'uvicorn']]), ['fastapi']],
  ])('detects %s', (_name, fetched, stacks) => {
    expect(detectStacks(fetched).stacks).toEqual(stacks);
  });

  it.each<[string, string]>([
    ['nginx/1.25', 'nginx'],
    ['Apache/2.4.58 (Ubuntu)', 'apache'],
    ['Caddy', 'caddy'],
    ['Apache', 'apache'],
    ['Apache-Coyote/1.1', 'unknown'],
  ])('detects server %s', (header, server) => {
    expect(detectStacks(home('', [['server', header]])).server).toBe(server);
  });

  it('reads several set-cookie headers', () => {
    const headers = new Headers();
    headers.append('set-cookie', 'XSRF-TOKEN=a; path=/');
    headers.append('set-cookie', 'laravel_session=b; path=/');
    expect(detectStacks({ status: 200, headers, body: '', hash: 'h' }).stacks).toEqual(['laravel', 'php']);
  });

  it('reads at most 200 meta tags', () => {
    const html = `${'<meta charset="utf-8">'.repeat(200)}<meta name="generator" content="WordPress 6.4">`;
    expect(detectStacks(home(html)).stacks).toEqual([]);
  });

  it('detects Laravel by an XSRF-TOKEN cookie next to a renamed *_session cookie', () => {
    const headers = new Headers();
    headers.append('set-cookie', 'XSRF-TOKEN=a; path=/');
    headers.append('set-cookie', 'mi_tienda_session=b; path=/; httponly');
    expect(detectStacks({ status: 200, headers, body: '', hash: 'h' }).stacks).toEqual(['laravel', 'php']);
  });

  it.each<[string, string[]]>([
    ['XSRF-TOKEN alone', ['XSRF-TOKEN=a; path=/']],
    ['a *_session cookie alone', ['shop_session=b; path=/']],
    ['a cookie that only contains _session', ['XSRF-TOKEN=a', 'my_session_id=b']],
  ])('does not take %s for Laravel', (_name, cookies) => {
    const headers = new Headers(cookies.map(c => ['set-cookie', c] as [string, string]));
    expect(detectStacks({ status: 200, headers, body: '', hash: 'h' }).stacks).not.toContain('laravel');
  });

  it.each<[string, Fetched]>([
    ['sessionid cookie', home('', [['set-cookie', 'sessionid=abc; HttpOnly']])],
    ['csrfmiddlewaretoken field', home('<form method="post"><input type="hidden" name="csrfmiddlewaretoken" value="x"></form>')],
  ])('detects Django by a %s', (_name, fetched) => {
    expect(detectStacks(fetched).stacks).toEqual(['django']);
  });

  it('returns nothing without signals', () => {
    expect(detectStacks(home('<html><body>hi</body></html>'))).toEqual({ stacks: [], server: 'unknown' });
  });
});

describe('sameHostScripts', () => {
  it('keeps scripts on the exact host and skips the rest, the www sibling included', () => {
    const html = '<script src="/a.js"></script><script src="https://www.ejemplo.com/b.js"></script>'
      + '<script src="https://cdn.otro.com/c.js"></script><script>inline()</script>';
    const result = sameHostScripts(html, 'ejemplo.com');
    expect(result.urls).toEqual(['https://ejemplo.com/a.js']);
    expect(result.skipped).toBe(2);
  });

  it('skips same-host scripts the bundle endpoint cannot fetch', () => {
    const html = '<script src="https://ejemplo.com:8443/p.js"></script>'
      + `<script src="/${'a'.repeat(MAX_PATH_LENGTH)}.js"></script><script src="/ok.js?v=1#x"></script>`;
    expect(sameHostScripts(html, 'ejemplo.com')).toEqual({ urls: ['https://ejemplo.com/ok.js?v=1'], skipped: 2 });
  });

  it('resolves relative sources against the page and drops credentials and fragments', () => {
    const html = '<script src="app.js"></script><script src="https://u:p@ejemplo.com/b.js#top"></script>';
    expect(sameHostScripts(html, 'ejemplo.com', 'https://ejemplo.com/es/home?a=1').urls)
      .toEqual(['https://ejemplo.com/es/app.js', 'https://ejemplo.com/b.js']);
  });

  it('reads at most 200 script tags', () => {
    const html = `${'<script></script>'.repeat(200)}<script src="/late.js"></script>`;
    expect(sameHostScripts(html, 'ejemplo.com')).toEqual({ urls: [], skipped: 0 });
  });

  it('caps own scripts at MAX_BUNDLES', () => {
    const html = [1, 2, 3, 4, 5].map(n => `<script src="/s${n}.js"></script>`).join('');
    const result = sameHostScripts(html, 'ejemplo.com');
    expect(result.urls).toHaveLength(3);
    expect(result.skipped).toBe(2);
  });

  it('skips non-https and data scripts and deduplicates', () => {
    const html = '<script src="http://ejemplo.com/x.js"></script><script src="data:text/javascript,1"></script>'
      + "<script type='module' src='/a.js'></script><script src=\"/a.js\"></script>";
    expect(sameHostScripts(html, 'ejemplo.com')).toEqual({ urls: ['https://ejemplo.com/a.js'], skipped: 1 });
  });

  it('counts each third-party script once, whatever its protocol', () => {
    const html = '<script src="https://cdn.otro.com/c.js"></script><script src="https://cdn.otro.com/c.js"></script>'
      + '<script src="http://cdn.otro.com/d.js"></script><script src="http://cdn.otro.com/e.js"></script>';
    expect(sameHostScripts(html, 'ejemplo.com')).toEqual({ urls: [], skipped: 3 });
  });
});

describe('adversarial bodies', () => {
  const SIZE = 65536;
  const fill = (unit: string) => unit.repeat(Math.ceil(SIZE / unit.length)).slice(0, SIZE);

  function timed<T>(run: () => T): T {
    const start = performance.now();
    const result = run();
    expect(performance.now() - start).toBeLessThan(50);
    return result;
  }

  it.each<[string, string]>([
    ['repeated <script', fill('<script')],
    ['<meta followed by a long run without >', '<meta ' + fill('generator wordpress ').slice(6)],
    ['repeated <script type="module"', fill('<script type="module" ')],
    ['a long run of <', fill('<')],
    ['long tags full of whitespace', fill(`<script${' '.repeat(3000)}>`)],
  ])('stays fast on %s', (_name, body) => {
    expect(body.length).toBe(SIZE);
    expect(timed(() => detectStacks(home(body)))).toEqual({ stacks: [], server: 'unknown' });
    expect(timed(() => sameHostScripts(body, 'ejemplo.com'))).toEqual({ urls: [], skipped: 0 });
  });
});
