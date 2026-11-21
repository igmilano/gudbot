import { MAX_BUNDLES, MAX_PATH_LENGTH } from '../shared/config';
import type { ServerId, StackId } from '../shared/types';
import type { Fetched } from './fetcher';

const STACK_ORDER: StackId[] = ['laravel', 'php', 'wordpress', 'next', 'vite', 'django', 'fastapi'];
const MAX_TAG_LENGTH = 2048;
const MAX_TAGS = 200;

// Bodies are attacker-controlled: every scan here must stay linear, so tags are found with indexOf
// and attribute regexes only ever run on one tag capped at MAX_TAG_LENGTH. Real pages carry far fewer
// than MAX_TAGS tags of a kind; the cap keeps a page stuffed with thousands of them cheap.
function* tags(html: string, name: 'script' | 'meta'): Generator<string> {
  const opener = new RegExp(`<${name}\\b`, 'gi');
  let match: RegExpExecArray | null;
  for (let count = 0; count < MAX_TAGS && (match = opener.exec(html)); count++) {
    const end = html.indexOf('>', match.index);
    if (end === -1) return;
    yield html.slice(match.index, Math.min(end + 1, match.index + MAX_TAG_LENGTH));
    opener.lastIndex = end + 1;
  }
}

function srcOf(tag: string): string | undefined {
  const src = /(?<=\s)src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
  return src ? src[1] ?? src[2] ?? src[3] : undefined;
}

function cookieNames(headers: Headers): string[] {
  const raw = headers.getSetCookie?.() ?? [headers.get('set-cookie') ?? ''];
  return raw.flatMap(line => line.split(/,(?=\s*[^;,=\s]+=)/))
    .map(cookie => cookie.split('=')[0].trim().toLowerCase())
    .filter(Boolean);
}

function detectServer(header: string): ServerId {
  if (header.startsWith('nginx')) return 'nginx';
  if (/^apache(?:\/|\s|$)/.test(header)) return 'apache';
  if (header.startsWith('caddy')) return 'caddy';
  return 'unknown';
}

function hasWordPressGenerator(html: string): boolean {
  for (const tag of tags(html, 'meta')) {
    const lower = tag.toLowerCase();
    if (lower.includes('generator') && lower.includes('wordpress')) return true;
  }
  return false;
}

function hasViteEntry(html: string): boolean {
  for (const tag of tags(html, 'script')) {
    if (/(?<=\s)type\s*=\s*["']?module(?![\w-])/i.test(tag) && srcOf(tag)?.startsWith('/assets/index-')) return true;
  }
  return false;
}

export function detectStacks(home: Fetched): { stacks: StackId[]; server: ServerId } {
  const found = new Set<StackId>();
  const cookies = cookieNames(home.headers);
  const poweredBy = (home.headers.get('x-powered-by') ?? '').toLowerCase();
  const server = (home.headers.get('server') ?? '').toLowerCase();
  const body = home.body;

  // Laravel names its session cookie after APP_NAME, so a renamed app shows up as XSRF-TOKEN plus some *_session.
  const laravelPair = cookies.includes('xsrf-token') && cookies.some(name => name.endsWith('_session'));
  if (cookies.includes('laravel_session') || laravelPair) found.add('laravel').add('php');
  if (poweredBy.indexOf('php') !== -1) found.add('php');
  if (body.indexOf('wp-content') !== -1 || hasWordPressGenerator(body)) found.add('wordpress').add('php');
  if (body.indexOf('/_next/') !== -1 || body.indexOf('__NEXT_DATA__') !== -1) found.add('next');
  if (body.indexOf('/@vite/') !== -1 || hasViteEntry(body)) found.add('vite');
  if (cookies.includes('csrftoken') || cookies.includes('sessionid') || body.indexOf('csrfmiddlewaretoken') !== -1) found.add('django');
  if (server.startsWith('uvicorn')) found.add('fastapi');

  return { stacks: STACK_ORDER.filter(id => found.has(id)), server: detectServer(server) };
}

/** Scripts the bundle endpoint can fetch: https on exactly `host`, default port, path and query within MAX_PATH_LENGTH. */
export function sameHostScripts(html: string, host: string, page = `https://${host}/`): { urls: string[]; skipped: number } {
  const own = new Set<string>();
  const skipped = new Set<string>();

  for (const tag of tags(html, 'script')) {
    const src = srcOf(tag);
    if (src === undefined) continue;
    let url: URL;
    try {
      url = new URL(src, page);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
    url.hash = '';
    const path = url.pathname + url.search;
    const fetchable = url.protocol === 'https:' && url.hostname === host && url.port === '' && path.length <= MAX_PATH_LENGTH;
    if (fetchable) own.add(`https://${host}${path}`);
    else skipped.add(url.href);
  }

  const urls = [...own].slice(0, MAX_BUNDLES);
  return { urls, skipped: skipped.size + own.size - urls.length };
}
