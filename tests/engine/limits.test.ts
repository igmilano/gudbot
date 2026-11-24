import { describe, expect, it } from 'vitest';
import { admit, dailyHeadStart, readStats } from '../../src/engine/limits';
import { COOLDOWN_S, DAILY_LIMIT } from '../../src/shared/config';
import { memoryKv } from '../helpers/kv';

const NOW = Date.UTC(2026, 10, 21, 15, 30, 0);

describe('admit', () => {
  it('admits the first scan as bot 0 with exactly 3 writes', async () => {
    const kv = memoryKv();
    const r = await admit(kv, '1.2.3.4', 'ejemplo.com', NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.bot).toBe(0);
    expect(kv.writes).toBe(3);
    expect(r.stats).toMatchObject({ day: '2026-11-21', used: 1, total: 1, limit: DAILY_LIMIT });
    expect(kv.ttls.get('ip:1.2.3.4:2026-11-21T15')).toBe(3600);
    expect(kv.ttls.get('cd:ejemplo.com')).toBe(COOLDOWN_S);
    expect(kv.ttls.has('stats')).toBe(true);
    expect(kv.ttls.get('stats')).toBeUndefined();
  });

  it('writes stats first so a failing stats put lands no writes', async () => {
    const kv = memoryKv();
    const keys: string[] = [];
    const put = kv.put.bind(kv);
    kv.put = async (key, value, opts) => { keys.push(key); return put(key, value, opts); };
    await admit(kv, '1.2.3.4', 'ejemplo.com', NOW);
    expect(keys[0]).toBe('stats');
  });

  it('treats a corrupt stats value as empty and still admits', async () => {
    const kv = memoryKv();
    kv.store.set('stats', '{not json');
    const r = await admit(kv, '1.2.3.4', 'ejemplo.com', NOW);
    expect(r.ok && r.stats).toMatchObject({ used: 1, total: 1 });
    kv.store.set('stats', JSON.stringify({ day: '2026-11-21', used: 'x' }));
    expect(await readStats(kv, NOW)).toMatchObject({ used: 0, total: 0 });
  });

  it('rejects a second scan of the same host with cooldown and no writes', async () => {
    const kv = memoryKv();
    await admit(kv, '1.2.3.4', 'ejemplo.com', NOW);
    kv.writes = 0;
    const r = await admit(kv, '5.6.7.8', 'ejemplo.com', NOW + 30_000);
    expect(r).toEqual({ ok: false, error: 'cooldown', retryAfterS: COOLDOWN_S - 30 });
    expect(kv.writes).toBe(0);
  });

  it('admits the host again once the cooldown expiry has passed', async () => {
    const kv = memoryKv();
    await admit(kv, '1.2.3.4', 'ejemplo.com', NOW);
    const r = await admit(kv, '1.2.3.4', 'ejemplo.com', NOW + (COOLDOWN_S + 1) * 1000);
    expect(r.ok).toBe(true);
  });

  it('rejects the seventh scan from the same ip in the hour with rate_ip', async () => {
    const kv = memoryKv();
    for (let i = 0; i < 6; i++) expect((await admit(kv, '1.2.3.4', `h${i}.com`, NOW)).ok).toBe(true);
    kv.writes = 0;
    const r = await admit(kv, '1.2.3.4', 'h10.com', NOW);
    expect(r).toEqual({ ok: false, error: 'rate_ip', retryAfterS: 30 * 60 });
    expect(kv.writes).toBe(0);
  });

  it('does not count scans from the previous hour against the ip limit', async () => {
    const kv = memoryKv();
    for (let i = 0; i < 10; i++) await admit(kv, '1.2.3.4', `h${i}.com`, NOW);
    const r = await admit(kv, '1.2.3.4', 'h10.com', NOW + 60 * 60 * 1000);
    expect(r.ok).toBe(true);
  });

  it('rejects with quota when the daily limit is used up', async () => {
    const kv = memoryKv();
    kv.store.set('stats', JSON.stringify({ day: '2026-11-21', used: DAILY_LIMIT, total: 900 }));
    const r = await admit(kv, '1.2.3.4', 'ejemplo.com', NOW);
    expect(r).toEqual({ ok: false, error: 'quota', retryAfterS: 8.5 * 60 * 60 });
    expect(kv.writes).toBe(0);
  });

  it('returns unavailable with a short wait when a put throws', async () => {
    const kv = memoryKv();
    kv.failPuts = true;
    expect(await admit(kv, '1.2.3.4', 'ejemplo.com', NOW)).toEqual({ ok: false, error: 'unavailable', retryAfterS: 3 });
    expect(kv.writes).toBe(0);
  });

  it('returns unavailable with a short wait when a get throws', async () => {
    const kv = memoryKv();
    kv.get = async () => { throw new Error('KV unavailable'); };
    expect(await admit(kv, '1.2.3.4', 'ejemplo.com', NOW)).toEqual({ ok: false, error: 'unavailable', retryAfterS: 3 });
  });

  it('counts every IPv6 address of one /64 against the same hourly limit', async () => {
    const kv = memoryKv();
    for (let i = 0; i < 6; i++) expect((await admit(kv, `2001:db8:abcd:12::${i + 1}`, `h${i}.com`, NOW)).ok).toBe(true);
    expect(await admit(kv, '2001:0db8:abcd:0012:ffff:1:2:3', 'h10.com', NOW)).toMatchObject({ ok: false, error: 'rate_ip' });
    expect((await admit(kv, '2001:db8:abcd:13::1', 'h11.com', NOW)).ok).toBe(true);
    expect(kv.store.get('ip:2001:db8:abcd:12::/64:2026-11-21T15')).toBe('6');
  });

  it('keys IPv4 and unparseable addresses as they are', async () => {
    const kv = memoryKv();
    await admit(kv, '1.2.3.4', 'a.com', NOW);
    await admit(kv, 'unknown', 'b.com', NOW);
    expect(kv.store.has('ip:1.2.3.4:2026-11-21T15')).toBe(true);
    expect(kv.store.has('ip:unknown:2026-11-21T15')).toBe(true);
  });

  it('uses the slot index before incrementing as the bot number', async () => {
    const kv = memoryKv();
    kv.store.set('stats', JSON.stringify({ day: '2026-11-21', used: 7, total: 40 }));
    const r = await admit(kv, '1.2.3.4', 'ejemplo.com', NOW);
    expect(r.ok && r.bot).toBe(7);
    expect(r.ok && r.stats).toMatchObject({ used: 8, total: 41 });
  });

  it('resets used on a new UTC day and keeps total', async () => {
    const kv = memoryKv();
    kv.store.set('stats', JSON.stringify({ day: '2026-11-20', used: DAILY_LIMIT, total: 900 }));
    const r = await admit(kv, '1.2.3.4', 'ejemplo.com', NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.bot).toBe(0);
    expect(r.stats).toMatchObject({ day: '2026-11-21', used: 1, total: 901 });
  });
});

describe('readStats', () => {
  it('returns zeros for today without writing when nothing is stored', async () => {
    const kv = memoryKv();
    expect(await readStats(kv, NOW)).toEqual({
      day: '2026-11-21', used: 0, total: 0, limit: DAILY_LIMIT, resetsAt: '2026-11-22T00:00:00.000Z',
    });
    expect(kv.writes).toBe(0);
  });

  it('resets used on a new UTC day and keeps total', async () => {
    const kv = memoryKv();
    kv.store.set('stats', JSON.stringify({ day: '2026-11-20', used: 120, total: 500 }));
    expect(await readStats(kv, NOW)).toMatchObject({ day: '2026-11-21', used: 0, total: 500 });
  });

  it('sets resetsAt to the next UTC midnight', async () => {
    const kv = memoryKv();
    const justBeforeMidnight = Date.UTC(2026, 11, 31, 23, 59, 59);
    expect((await readStats(kv, justBeforeMidnight)).resetsAt).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('daily head start', () => {
  it('starts a new day with the configured scans already used', async () => {
    const kv = memoryKv();
    expect((await readStats(kv, NOW, '25')).used).toBe(25);
    const r = await admit(kv, '1.2.3.4', 'ejemplo.com', NOW, '25');
    expect(r).toMatchObject({ ok: true, bot: 25, stats: { used: 26, total: 1 } });
    expect((await readStats(kv, NOW, '25')).used).toBe(26);
  });

  it('picks a stable value inside a range for each day', () => {
    const picks = ['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25'].map(day => dailyHeadStart('20-30', day));
    for (const pick of picks) expect(pick).toBeGreaterThanOrEqual(20), expect(pick).toBeLessThanOrEqual(30);
    expect(new Set(picks).size).toBeGreaterThan(1);
    expect(dailyHeadStart('20-30', '2026-11-21')).toBe(picks[0]);
  });

  it('ignores a missing or malformed setting and never exceeds the daily limit', () => {
    for (const setting of [undefined, '', 'abc', '-5', '20-']) expect(dailyHeadStart(setting, '2026-11-21')).toBe(0);
    expect(dailyHeadStart('999', '2026-11-21')).toBe(DAILY_LIMIT);
  });
});
