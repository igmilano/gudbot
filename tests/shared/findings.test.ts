import { describe, expect, it } from 'vitest';
import { classify } from '../../src/shared/findings';
import type { CheckResult } from '../../src/shared/types';

const HOME = ['hsts', 'csp', 'x-content-type', 'referrer-policy', 'cookie-flags', 'version-leak'];
const blocked = (id: string): CheckResult => ({ id, status: 'unknown', reason: 'blocked' });

describe('classify siteBlocked', () => {
  it('is true when every home-page check was blocked', () => {
    expect(classify([...HOME.map(blocked), { id: 'spf', status: 'pass' }, { id: 'env-file', status: 'pass' }]).siteBlocked).toBe(true);
  });

  it('is false when some home-page check went through or failed for another reason', () => {
    expect(classify([...HOME.slice(1).map(blocked), { id: 'hsts', status: 'pass' }]).siteBlocked).toBe(false);
    expect(classify([...HOME.slice(1).map(blocked), { id: 'hsts', status: 'unknown', reason: 'ambiguous' }]).siteBlocked).toBe(false);
  });

  it('is false when only path checks were blocked or there are no home-page checks', () => {
    expect(classify([blocked('env-file'), blocked('git-head')]).siteBlocked).toBe(false);
    expect(classify([]).siteBlocked).toBe(false);
  });

  it('works on results saved before it existed, ignoring ids no longer in the catalog', () => {
    const saved: CheckResult[] = [
      ...HOME.map(blocked), blocked('form-over-http'), blocked('hijacked-cdn'), blocked('retired-check'),
      blocked('env-file'), { id: 'https-redirect', status: 'pass' }, { id: 'caa', status: 'fail' },
      { id: 'ai-robots', status: 'info', evidence: 'no_rules' }, { id: 'ai-ua-gptbot', status: 'unknown', reason: 'ambiguous' },
    ];
    expect(classify(saved).siteBlocked).toBe(true);
  });
});
