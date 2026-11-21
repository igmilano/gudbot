import { queryDoh } from './doh';

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const LABEL = /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/;
const IPV4 = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;

export function normalizeHost(input: string): { ok: true; host: string } | { ok: false; error: 'invalid_host' } {
  const invalid = { ok: false, error: 'invalid_host' } as const;
  const trimmed = input.trim();
  if (!trimmed) return invalid;
  // URL drops default ports (":443", ":80"), so explicit ports are detected on the raw authority.
  const authority = trimmed.replace(SCHEME, '').split(/[/?#\\]/)[0];
  if (/:\d*$/.test(authority)) return invalid;

  let url: URL;
  try {
    url = new URL(SCHEME.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return invalid;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return invalid;
  if (url.username || url.password || url.port) return invalid;

  const host = url.hostname.replace(/\.$/, '');
  // URL canonicalizes numeric hosts (e.g. "0x7f.1" becomes "127.0.0.1"), so checking the parsed form catches every IPv4 spelling.
  if (host.startsWith('[') || IPV4.test(host)) return invalid;
  if (host.length > 253) return invalid;
  const labels = host.split('.');
  if (labels.length < 2 || !labels.every(l => LABEL.test(l))) return invalid;
  return { ok: true, host };
}

function parseIpv4(ip: string): number[] | null {
  if (!IPV4.test(ip)) return null;
  const octets = ip.split('.').map(Number);
  return octets.every(o => o <= 255) ? octets : null;
}

export function parseIpv6(ip: string): number[] | null {
  let text = ip.toLowerCase();
  const tail: number[] = [];
  const lastColon = text.lastIndexOf(':');
  if (text.includes('.', lastColon)) {
    const v4 = parseIpv4(text.slice(lastColon + 1));
    if (!v4) return null;
    tail.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3]);
    text = text.slice(0, lastColon + 1);
    if (!text.endsWith('::')) text = text.slice(0, -1);
  }

  const parseGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const groups = part.split(':');
    if (!groups.every(g => /^[0-9a-f]{1,4}$/.test(g))) return null;
    return groups.map(g => parseInt(g, 16));
  };

  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = parseGroups(halves[0]);
  const rest = halves.length === 2 ? parseGroups(halves[1]) : [];
  if (!head || !rest) return null;
  const known = head.length + rest.length + tail.length;
  if (halves.length === 2 ? known > 7 : known !== 8) return null;
  return [...head, ...Array(8 - known).fill(0), ...rest, ...tail];
}

function isPublicIpv4([a, b, c]: number[]): boolean {
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

export function isPublicIp(ip: string): boolean {
  const v4 = parseIpv4(ip);
  if (v4) return isPublicIpv4(v4);

  const g = parseIpv6(ip);
  if (!g) return false;
  const zeroPrefix = (n: number) => g.slice(0, n).every(x => x === 0);
  if (zeroPrefix(5) && g[5] === 0xffff) return isPublicIpv4([g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff]);
  // The whole ::/96 block covers "::", "::1" and the deprecated IPv4-compatible form.
  if (zeroPrefix(6)) return false;
  if (zeroPrefix(4) && g[4] === 0xffff && g[5] === 0) return false;
  if (g[0] === 0x64 && g[1] === 0xff9b && (g[2] === 1 || g.slice(2, 6).every(x => x === 0))) return false;
  if (g[0] === 0x100 && g.slice(1, 4).every(x => x === 0)) return false;
  if (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0x0db8)) return false;
  if (g[0] === 0x2002) return false;
  if ((g[0] & 0xffc0) === 0xfe80) return false;
  if ((g[0] & 0xfe00) === 0xfc00) return false;
  if ((g[0] & 0xff00) === 0xff00) return false;
  return true;
}

export function stripWww(host: string): string {
  return host.replace(/^www\./, '');
}

export function sameSite(a: string, b: string): boolean {
  return stripWww(a) === stripWww(b);
}

const ADDRESS_TYPES = new Set([1, 28]);

async function queryAddresses(host: string, type: 'A' | 'AAAA', fetchFn: typeof fetch): Promise<string[]> {
  const body = await queryDoh(host, type, fetchFn);
  return (body.Answer ?? []).filter(r => ADDRESS_TYPES.has(r.type)).map(r => r.data);
}

export async function resolvePublic(
  host: string,
  fetchFn: typeof fetch,
): Promise<{ ok: true } | { ok: false; error: 'private_host' | 'unreachable' }> {
  let addresses: string[];
  try {
    addresses = (await Promise.all([queryAddresses(host, 'A', fetchFn), queryAddresses(host, 'AAAA', fetchFn)])).flat();
  } catch {
    return { ok: false, error: 'unreachable' };
  }
  if (!addresses.length) return { ok: false, error: 'unreachable' };
  if (!addresses.every(isPublicIp)) return { ok: false, error: 'private_host' };
  return { ok: true };
}
