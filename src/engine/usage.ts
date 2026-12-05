import type { CheckResult, Env, ServerId, StackId } from '../shared/types';
import { clientKey } from './limits';

type UsageEnv = Pick<Env, 'USAGE' | 'TOKEN_SECRET'>;

const CLIENT_HEX = 16;
const encoder = new TextEncoder();

/** The same value for every scan from one client, from which its address cannot be read back. */
export async function clientHash(ip: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(`usage:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(clientKey(ip))));
  return Array.from(mac, b => b.toString(16).padStart(2, '0')).join('').slice(0, CLIENT_HEX);
}

// Usage logging must never cost a visitor their scan.
function write(env: UsageEnv, blobs: string[], host: string): void {
  try {
    env.USAGE?.writeDataPoint({ indexes: [host], blobs });
  } catch {}
}

function writeFails(env: UsageEnv, host: string, client: string, results: CheckResult[]): void {
  for (const result of results) if (result.status === 'fail') write(env, ['fail', host, client, result.id], host);
}

export async function logStart(env: UsageEnv, ip: string, host: string, stacks: StackId[], server: ServerId, results: CheckResult[]): Promise<void> {
  if (!env.USAGE) return;
  const client = await clientHash(ip, env.TOKEN_SECRET);
  write(env, ['start', host, client, stacks.join(','), server], host);
  writeFails(env, host, client, results);
}

export async function logFails(env: UsageEnv, ip: string, host: string, results: CheckResult[]): Promise<void> {
  if (!env.USAGE || !results.some(result => result.status === 'fail')) return;
  writeFails(env, host, await clientHash(ip, env.TOKEN_SECRET), results);
}
