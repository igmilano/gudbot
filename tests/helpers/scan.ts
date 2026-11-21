import { probeFetch } from '../../src/engine/fetcher';
import type { RunCtx } from '../../src/engine/run';

function randomHex(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length / 2));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export async function fixtureCtx(origin: string): Promise<RunCtx> {
  const home = await probeFetch(`${origin}/`, {}, fetch);
  const base = await probeFetch(`${origin}/${randomHex(16)}`, {}, fetch);
  if ('error' in home || 'error' in base) throw new Error(`fixture at ${origin} did not answer`);
  return { origin, host: '127.0.0.1', base: { status: base.status, hash: base.hash }, homeStatus: home.status };
}
