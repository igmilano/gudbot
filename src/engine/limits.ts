import { COOLDOWN_S, DAILY_LIMIT, IP_LIMITS } from '../shared/config';
import type { Stats } from '../shared/types';
import { parseIpv6 } from './guard';

export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

export type Admission =
  | { ok: true; bot: number; stats: Stats }
  | { ok: false; error: 'rate_ip' | 'cooldown' | 'quota' | 'unavailable'; retryAfterS?: number };

const STATS_KEY = 'stats';
const DAY_MS = 86_400_000;
// KV takes one write per second per key, so a busy second can refuse the stats put; a retry soon after works.
const KV_RETRY_S = 3;

function nextUtcMidnight(nowMs: number): number {
  return Math.floor(nowMs / DAY_MS) * DAY_MS + DAY_MS;
}

function secondsUntil(targetMs: number, nowMs: number): number {
  return Math.max(1, Math.ceil((targetMs - nowMs) / 1000));
}

function parseStoredStats(raw: string | null): { day: string; used: number; total: number } | null {
  try {
    const parsed = JSON.parse(raw ?? 'null');
    if (typeof parsed?.day === 'string' && Number.isFinite(parsed.used) && Number.isFinite(parsed.total)) return parsed;
  } catch {}
  return null;
}

/** Scans a day starts with already counted as used: a number or a "min-max" range, picked per day. */
export function dailyHeadStart(setting: string | undefined, day: string): number {
  const range = /^(\d{1,3})(?:-(\d{1,3}))?$/.exec(setting?.trim() ?? '');
  if (!range) return 0;
  const min = Number(range[1]);
  const span = Math.max(0, Number(range[2] ?? min) - min) + 1;
  let hash = 0;
  for (const char of day) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return Math.min(min + (hash % span), DAILY_LIMIT);
}

export async function readStats(kv: KVLike, nowMs: number, headStart?: string): Promise<Stats> {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const stored = parseStoredStats(await kv.get(STATS_KEY));
  return {
    day,
    used: stored?.day === day ? stored.used : dailyHeadStart(headStart, day),
    total: stored?.total ?? 0,
    limit: DAILY_LIMIT,
    resetsAt: new Date(nextUtcMidnight(nowMs)).toISOString(),
  };
}

// One subscriber usually gets a whole IPv6 /64, so every address in it counts as the same client.
export function clientKey(ip: string): string {
  const groups = ip.includes(':') ? parseIpv6(ip) : null;
  return groups ? `${groups.slice(0, 4).map(g => g.toString(16)).join(':')}::/64` : ip;
}

const IP_KEEP_S = Math.max(...IP_LIMITS.map(limit => limit.windowS));

function parseStamps(raw: string | null, nowS: number): number[] {
  try {
    const parsed = JSON.parse(raw ?? '[]');
    if (Array.isArray(parsed)) return parsed.filter((s): s is number => Number.isFinite(s) && s > nowS - IP_KEEP_S).sort((a, b) => a - b);
  } catch {}
  return [];
}

/** Seconds until every window has room again, or 0 when the IP may scan now. */
function ipWait(stamps: number[], nowS: number): number {
  let wait = 0;
  for (const { windowS, max } of IP_LIMITS) {
    const inWindow = stamps.filter(s => s > nowS - windowS);
    if (inWindow.length >= max) wait = Math.max(wait, inWindow[inWindow.length - max] + windowS - nowS);
  }
  return wait;
}

export async function admit(kv: KVLike, ip: string, host: string, nowMs: number, headStart?: string): Promise<Admission> {
  try {
    const nowS = Math.floor(nowMs / 1000);
    const ipKey = `ip:${clientKey(ip)}`;
    const stamps = parseStamps(await kv.get(ipKey), nowS);
    const wait = ipWait(stamps, nowS);
    if (wait > 0) return { ok: false, error: 'rate_ip', retryAfterS: Math.max(1, wait) };

    const cooldownKey = `cd:${host}`;
    // KV expiry is lazy, so the stored expiry decides whether the cooldown is still active.
    const cooldownUntilS = Number(await kv.get(cooldownKey)) || 0;
    if (cooldownUntilS * 1000 > nowMs)
      return { ok: false, error: 'cooldown', retryAfterS: secondsUntil(cooldownUntilS * 1000, nowMs) };

    const stats = await readStats(kv, nowMs, headStart);
    if (stats.used >= DAILY_LIMIT)
      return { ok: false, error: 'quota', retryAfterS: secondsUntil(Date.parse(stats.resetsAt), nowMs) };

    const next: Stats = { ...stats, used: stats.used + 1, total: stats.total + 1 };
    // Stats goes first: once the daily KV write limit is hit, the first put fails and nothing lands.
    await kv.put(STATS_KEY, JSON.stringify({ day: next.day, used: next.used, total: next.total }));
    await kv.put(ipKey, JSON.stringify([...stamps, nowS]), { expirationTtl: IP_KEEP_S });
    await kv.put(cooldownKey, String(Math.ceil(nowMs / 1000) + COOLDOWN_S), { expirationTtl: COOLDOWN_S });
    return { ok: true, bot: stats.used, stats: next };
  } catch {
    return { ok: false, error: 'unavailable', retryAfterS: KV_RETRY_S };
  }
}
