import { describe, expect, it } from 'vitest';
import { CATALOG } from '../../src/catalog/index';
import { MAX_SKIPPED_BUNDLES, parseShareRequest, shareableResults } from '../../src/shared/report';
import type { CheckResult } from '../../src/shared/types';

describe('shareableResults', () => {
  it('drops evidence and subjects read from the site', () => {
    expect(shareableResults([
      { id: 'env-file', status: 'fail', evidence: 'APP_KEY=base64:****' },
      { id: 'sourcemap', status: 'fail', evidence: '/assets/app.js.map' },
    ])).toEqual([{ id: 'env-file', status: 'fail' }, { id: 'sourcemap', status: 'fail' }]);
  });

  it('keeps the coded evidence of AI checks', () => {
    const results: CheckResult[] = [
      { id: 'ai-robots', status: 'info', evidence: 'blocks:GPTBot,ClaudeBot' },
      { id: 'ai-llms-txt', status: 'info', evidence: 'absent' },
      { id: 'ai-ua-gptbot', status: 'unknown', reason: 'blocked' },
    ];
    expect(shareableResults(results)).toEqual(results);
  });

  it('keeps the severity and the evidence of version checks only', () => {
    const version: CheckResult = { id: 'next-cve', status: 'fail', severity: 'critical', evidence: '15.5.27 → 15.5.29 · GHSA-2464-fhr4-w9xw' };
    expect(shareableResults([version, { id: 'env-file', status: 'fail', severity: 'critical' }]))
      .toEqual([version, { id: 'env-file', status: 'fail' }]);
    expect(parseShareRequest({ results: [version], skippedBundles: 0 })).toEqual({ results: [version], skippedBundles: 0 });
    for (const bad of [
      { id: 'env-file', status: 'fail', severity: 'critical' },
      { id: 'next-cve', status: 'fail', severity: 'urgent' },
      { id: 'next-cve', status: 'fail', evidence: '15.5.27 → 15.5.29 · visit evil.example' },
    ]) expect(parseShareRequest({ results: [bad], skippedBundles: 0 })).toBeNull();
  });

  it('keeps one result per check, the worst one, in first-seen order', () => {
    expect(shareableResults([
      { id: 'supabase-table-readable', subject: 'profiles', status: 'pass' },
      { id: 'env-file', status: 'pass' },
      { id: 'supabase-table-readable', subject: 'orders', status: 'fail' },
      { id: 'supabase-table-readable', subject: 'logs', status: 'unknown', reason: 'timeout' },
    ])).toEqual([{ id: 'supabase-table-readable', status: 'fail' }, { id: 'env-file', status: 'pass' }]);
  });

  it('skips ids that are not in the catalog', () => {
    expect(shareableResults([{ id: 'made-up', status: 'fail' }])).toEqual([]);
  });
});

describe('parseShareRequest', () => {
  const valid = {
    results: [
      { id: 'env-file', status: 'fail' },
      { id: 'git-head', status: 'unknown', reason: 'timeout' },
      { id: 'ai-robots', status: 'info', evidence: 'blocks:GPTBot' },
    ],
    skippedBundles: 2,
  };

  it('accepts what shareableResults produces', () => {
    expect(parseShareRequest(valid)).toEqual(valid);
    const full = shareableResults(CATALOG.map(c => ({ id: c.id, status: 'pass' })));
    expect(parseShareRequest({ results: full, skippedBundles: 0 })?.results).toHaveLength(CATALOG.length);
  });

  it.each([
    ['an unknown id', { id: 'made-up', status: 'fail' }],
    ['an unknown status', { id: 'env-file', status: 'broken' }],
    ['an unknown reason', { id: 'env-file', status: 'unknown', reason: 'because' }],
    ['a subject', { id: 'supabase-table-readable', status: 'fail', subject: 'orders' }],
    ['an extra field', { id: 'env-file', status: 'fail', note: 'hi' }],
    ['evidence on a security check', { id: 'env-file', status: 'fail', evidence: 'APP_KEY=****' }],
    ['an unknown AI code', { id: 'ai-robots', status: 'info', evidence: 'visit spam.example' }],
    ['an unknown bot', { id: 'ai-robots', status: 'info', evidence: 'blocks:GPTBot,EvilBot' }],
    ['a repeated bot', { id: 'ai-robots', status: 'info', evidence: 'blocks:GPTBot,GPTBot' }],
    ['an empty bot list', { id: 'ai-robots', status: 'info', evidence: 'blocks:' }],
    ['non-string evidence', { id: 'ai-robots', status: 'info', evidence: 1 }],
    ['a non-object', 'env-file'],
    ['an array', ['env-file', 'fail']],
    ['null', null],
  ])('rejects %s', (_label, result) => {
    expect(parseShareRequest({ results: [result], skippedBundles: 0 })).toBeNull();
  });

  it('rejects repeated ids', () => {
    expect(parseShareRequest({ results: [{ id: 'env-file', status: 'fail' }, { id: 'env-file', status: 'pass' }], skippedBundles: 0 })).toBeNull();
  });

  it('rejects more results than the catalog has checks', () => {
    const results = Array.from({ length: CATALOG.length + 1 }, () => ({ id: 'env-file', status: 'fail' }));
    expect(parseShareRequest({ results, skippedBundles: 0 })).toBeNull();
  });

  it.each([-1, 1.5, MAX_SKIPPED_BUNDLES + 1, '2', undefined])('rejects skippedBundles %s', (skippedBundles) => {
    expect(parseShareRequest({ results: [], skippedBundles })).toBeNull();
  });

  it('rejects results that are not an array', () => {
    expect(parseShareRequest({ results: { id: 'env-file', status: 'fail' }, skippedBundles: 0 })).toBeNull();
  });
});
