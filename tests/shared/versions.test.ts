import { describe, expect, it } from 'vitest';
import { compareVersions, isVersionEvidence, VERSION } from '../../src/shared/versions';

describe('compareVersions', () => {
  it('orders by numeric core, with a prerelease before its release', () => {
    const sorted = ['15.5.29', '0', '15.5.27', '15.5.28-canary.10', '15.5.28', '15.5.28-canary.9', '9.9.9', '16.0.0'];
    expect([...sorted].sort(compareVersions)).toEqual(['0', '9.9.9', '15.5.27', '15.5.28-canary.9', '15.5.28-canary.10', '15.5.28', '15.5.29', '16.0.0']);
    expect(compareVersions('15.5.27', '15.5.27')).toBe(0);
  });
});

describe('VERSION', () => {
  it('accepts plain and prerelease versions and nothing else', () => {
    for (const ok of ['15.5.27', '19.2.0-canary-0bdb9206-20250818', '14.3.0-canary.87']) expect(VERSION.test(ok)).toBe(true);
    for (const bad of ['15.5', 'v15.5.27', '15.5.27 ', '15.5.27-<script>', `1.2.3-${'a'.repeat(61)}`]) expect(VERSION.test(bad)).toBe(false);
  });
});

describe('isVersionEvidence', () => {
  it('accepts only the evidence the version check writes', () => {
    expect(isVersionEvidence('15.5.27 → 15.5.29 · GHSA-2464-fhr4-w9xw, GHSA-p3m5-59mp-jv5r')).toBe(true);
    expect(isVersionEvidence('12.0.0 · GHSA-aaaa-bbbb-cccc +14')).toBe(true);
    expect(isVersionEvidence('15.5.27 → 15.5.29 · visit evil.example')).toBe(false);
    expect(isVersionEvidence('15.5.27 → 15.5.29')).toBe(false);
  });
});
