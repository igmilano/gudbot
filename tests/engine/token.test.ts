import { describe, expect, it } from 'vitest';
import { signToken, verifyToken, type ScanClaims } from '../../src/engine/token';

const SECRET = 'test-secret';
const IP = '203.0.113.7';
const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const claims: ScanClaims = {
  host: 'ejemplo.com',
  ip: IP,
  stacks: ['laravel', 'php'],
  server: 'nginx',
  base: { status: 404, hash: 'abc123' },
  homeStatus: 200,
  bot: 2,
  exp: 1000,
  paths: ['/', '/app.js'],
};

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signRaw(body: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return `${body}.${base64url(new Uint8Array(mac))}`;
}

describe('scan token', () => {
  it('round-trips the same claims', async () => {
    const token = await signToken(claims, SECRET);
    const result = await verifyToken(token, SECRET, IP, 900);
    expect(result).toEqual({ ok: true, claims, sig: token.split('.')[1] });
  });

  it('rejects a tampered body', async () => {
    const token = await signToken(claims, SECRET);
    const [, sig] = token.split('.');
    const forged = base64url(new TextEncoder().encode(JSON.stringify({ ...claims, host: 'otro.com' })));
    expect(await verifyToken(`${forged}.${sig}`, SECRET, IP, 900)).toEqual({ ok: false, error: 'token' });
  });

  it('rejects a token signed with a different secret', async () => {
    const token = await signToken(claims, 'other-secret');
    expect(await verifyToken(token, SECRET, IP, 900)).toEqual({ ok: false, error: 'token' });
  });

  it('rejects an expired token', async () => {
    const token = await signToken(claims, SECRET);
    expect(await verifyToken(token, SECRET, IP, 1001)).toEqual({ ok: false, error: 'expired' });
  });

  it('rejects a token used from a different ip', async () => {
    const token = await signToken(claims, SECRET);
    expect(await verifyToken(token, SECRET, '198.51.100.1', 900)).toEqual({ ok: false, error: 'ip' });
  });

  it('reports expiry before a wrong ip', async () => {
    const token = await signToken(claims, SECRET);
    expect(await verifyToken(token, SECRET, '198.51.100.1', 1001)).toEqual({ ok: false, error: 'expired' });
  });

  it('rejects a string without a dot', async () => {
    expect(await verifyToken('nodothere', SECRET, IP, 900)).toEqual({ ok: false, error: 'token' });
  });

  it('checks the signature before expiry', async () => {
    const token = await signToken(claims, 'other-secret');
    expect(await verifyToken(token, SECRET, IP, 5000)).toEqual({ ok: false, error: 'token' });
  });

  it('rejects a correctly signed payload that is not json', async () => {
    const token = await signRaw(base64url(new TextEncoder().encode('not json')), SECRET);
    expect(await verifyToken(token, SECRET, IP, 900)).toEqual({ ok: false, error: 'token' });
  });

  it('rejects a correctly signed json payload without numeric exp and string ip', async () => {
    for (const payload of ['null', '[]', '{"ip":"203.0.113.7"}', '{"ip":"203.0.113.7","exp":"1000"}', '{"exp":1000}']) {
      const token = await signRaw(base64url(new TextEncoder().encode(payload)), SECRET);
      expect(await verifyToken(token, SECRET, IP, 900)).toEqual({ ok: false, error: 'token' });
    }
  });

  it('rejects a signature whose last character differs only in unused bits', async () => {
    const token = await signToken(claims, SECRET);
    const last = token[token.length - 1];
    const twin = BASE64URL[BASE64URL.indexOf(last) ^ 1];
    expect(await verifyToken(token.slice(0, -1) + twin, SECRET, IP, 900)).toEqual({ ok: false, error: 'token' });
  });

  it('rejects a signature with padding appended', async () => {
    const token = await signToken(claims, SECRET);
    expect(await verifyToken(`${token}=`, SECRET, IP, 900)).toEqual({ ok: false, error: 'token' });
  });

  it('rejects a signature with trailing whitespace', async () => {
    const token = await signToken(claims, SECRET);
    expect(await verifyToken(`${token} `, SECRET, IP, 900)).toEqual({ ok: false, error: 'token' });
  });

  it('rejects a body with padding appended', async () => {
    const token = await signToken({ ...claims, host: 'ejemplo.com~?' }, SECRET);
    const [body, sig] = token.split('.');
    expect(await verifyToken(`${body}=.${sig}`, SECRET, IP, 900)).toEqual({ ok: false, error: 'token' });
  });

  it('uses base64url without padding', async () => {
    const unsafe = { ...claims, host: 'ejemplo.com~?' };
    expect(btoa(JSON.stringify(unsafe))).toMatch(/\+/);
    expect(btoa(JSON.stringify(unsafe))).toMatch(/=$/);
    const token = await signToken(unsafe, SECRET);
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect((await verifyToken(token, SECRET, IP, 900)).ok).toBe(true);
  });
});
