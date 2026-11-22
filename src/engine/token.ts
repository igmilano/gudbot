import type { Baseline, ServerId, StackId } from '../shared/types';

export interface ScanClaims {
  host: string; ip: string; stacks: StackId[]; server: ServerId; base: Baseline; homeStatus: number; bot: number; exp: number;
  // pathname + search of the final home page, then of each bundle: the only paths the bundle endpoint will fetch.
  paths: string[];
}

export type VerifyResult = { ok: true; claims: ScanClaims; sig: string } | { ok: false; error: 'token' | 'expired' | 'ip' };

const encoder = new TextEncoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function signToken(claims: ScanClaims, secret: string): Promise<string> {
  const body = toBase64Url(encoder.encode(JSON.stringify(claims)));
  const mac = await crypto.subtle.sign('HMAC', await importKey(secret), encoder.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(mac))}`;
}

function isCanonical(text: string): boolean {
  try {
    return toBase64Url(fromBase64Url(text)) === text;
  } catch {
    return false;
  }
}

function isScanClaims(value: unknown): value is ScanClaims {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { exp, ip } = value as Record<string, unknown>;
  return typeof exp === 'number' && typeof ip === 'string';
}

// `graceS` keeps a token usable past `exp`, for calls that only need proof of a recent scan.
export async function verifyToken(token: string, secret: string, ip: string, nowS: number, graceS = 0): Promise<VerifyResult> {
  const parts = token.split('.');
  if (parts.length !== 2) return { ok: false, error: 'token' };
  const [body, sig] = parts;
  // atob tolerates padding, whitespace and unused trailing bits, so several strings decode to the same
  // signature; only the canonical form is accepted so that `sig` is a stable replay key.
  if (!body || !sig || !isCanonical(body) || !isCanonical(sig)) return { ok: false, error: 'token' };

  let claims: unknown;
  try {
    const valid = await crypto.subtle.verify('HMAC', await importKey(secret), fromBase64Url(sig), encoder.encode(body));
    if (!valid) return { ok: false, error: 'token' };
    claims = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
  } catch {
    return { ok: false, error: 'token' };
  }
  if (!isScanClaims(claims)) return { ok: false, error: 'token' };

  if (nowS > claims.exp + graceS) return { ok: false, error: 'expired' };
  if (claims.ip !== ip) return { ok: false, error: 'ip' };
  return { ok: true, claims, sig };
}
