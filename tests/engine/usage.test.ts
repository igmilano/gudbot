import { describe, expect, it } from 'vitest';
import { clientHash, logFails, logStart } from '../../src/engine/usage';
import type { CheckResult } from '../../src/shared/types';
import { memoryUsage } from '../helpers/usage';

const SECRET = 'token-secret';
const results: CheckResult[] = [
  { id: 'hsts', status: 'fail' },
  { id: 'csp', status: 'pass' },
  { id: 'env-file', status: 'fail', evidence: 'DB_PASSWORD=••••' },
  { id: 'caa', status: 'unknown', reason: 'blocked' },
];

describe('clientHash', () => {
  it('gives one client the same short hash without holding its address', async () => {
    const hash = await clientHash('203.0.113.7', SECRET);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(hash).toBe(await clientHash('203.0.113.7', SECRET));
    expect(hash).not.toBe(await clientHash('203.0.113.8', SECRET));
    expect(hash).not.toBe(await clientHash('203.0.113.7', 'other-secret'));
  });

  it('treats every address in an IPv6 /64 as the same client', async () => {
    expect(await clientHash('2001:db8:1:2::1', SECRET)).toBe(await clientHash('2001:db8:1:2:ffff::9', SECRET));
    expect(await clientHash('2001:db8:1:2::1', SECRET)).not.toBe(await clientHash('2001:db8:1:3::1', SECRET));
  });
});

describe('logStart', () => {
  it('logs the scan and one point per failed check, with no evidence', async () => {
    const usage = memoryUsage();
    await logStart({ USAGE: usage, TOKEN_SECRET: SECRET }, '203.0.113.7', 'ejemplo.com', ['laravel', 'php'], 'nginx', results);
    const client = await clientHash('203.0.113.7', SECRET);
    expect(usage.points).toEqual([
      { indexes: ['ejemplo.com'], blobs: ['start', 'ejemplo.com', client, 'laravel,php', 'nginx'] },
      { indexes: ['ejemplo.com'], blobs: ['fail', 'ejemplo.com', client, 'hsts'] },
      { indexes: ['ejemplo.com'], blobs: ['fail', 'ejemplo.com', client, 'env-file'] },
    ]);
    expect(JSON.stringify(usage.points)).not.toContain('203.0.113.7');
  });

  it('does nothing without the binding and never throws when a write fails', async () => {
    await expect(logStart({ TOKEN_SECRET: SECRET }, '203.0.113.7', 'ejemplo.com', [], 'unknown', results)).resolves.toBeUndefined();
    const broken = { writeDataPoint: () => { throw new Error('boom'); } };
    await expect(logStart({ USAGE: broken, TOKEN_SECRET: SECRET }, '203.0.113.7', 'ejemplo.com', [], 'unknown', results)).resolves.toBeUndefined();
  });
});

describe('logFails', () => {
  it('logs only failed checks and nothing when none failed', async () => {
    const usage = memoryUsage();
    await logFails({ USAGE: usage, TOKEN_SECRET: SECRET }, '203.0.113.7', 'ejemplo.com', [{ id: 'csp', status: 'pass' }]);
    expect(usage.points).toEqual([]);
    await logFails({ USAGE: usage, TOKEN_SECRET: SECRET }, '203.0.113.7', 'ejemplo.com', results);
    expect(usage.points.map(p => p.blobs?.[3])).toEqual(['hsts', 'env-file']);
  });
});
