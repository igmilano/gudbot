import { describe, expect, it } from 'vitest';
import { getCheck } from '../../src/catalog/index';
import { classify } from '../../src/shared/findings';
import { agentPrompt } from '../../src/shared/prompt';
import type { CheckResult } from '../../src/shared/types';

const RESULTS: CheckResult[] = [
  { id: 'hsts', status: 'fail' },
  { id: 'ds-store', status: 'fail' },
  { id: 'env-file', status: 'fail', evidence: 'APP_KEY=base64:zq9LEAKED' },
  { id: 'supabase-table-readable', status: 'fail', subject: 'profiles', evidence: '[{"email":"a@b.c"}]' },
  { id: 'git-head', status: 'pass' },
  { id: 'dmarc', status: 'unknown', reason: 'timeout' },
];

describe('agentPrompt', () => {
  it('lists the problems by severity, then the improvements, each with why and fix', () => {
    const env = getCheck('env-file')!;
    const hsts = getCheck('hsts')!;
    const prompt = agentPrompt('ejemplo.com', 'nginx', classify(RESULTS), 'en');
    expect(prompt.startsWith('GudBot checked ejemplo.com from outside. Fix this in the site code:\n\n1. ')).toBe(true);
    expect(prompt).toContain(`1. ${env.title.en}\n${env.why.en}\n${env.fix.generic.en}\nFix for nginx:\n\`\`\`\n${env.fix.nginx}\n\`\`\`\n`);
    expect(prompt).toContain(`${getCheck('supabase-table-readable')!.title.en} (profiles)`);
    expect(prompt).toContain(`\n\nRecommended improvements:\n\n1. ${hsts.title.en}\n${hsts.why.en}\n${hsts.fix.generic.en}\nFix for nginx:`);
    expect(prompt.indexOf(getCheck('ds-store')!.title.en)).toBeLessThan(prompt.indexOf('Recommended improvements'));
    expect(prompt).not.toContain(getCheck('git-head')!.title.en);
    expect(prompt).not.toContain(getCheck('dmarc')!.title.en);
    expect(prompt.endsWith('```')).toBe(true);
  });

  it('includes the version evidence and files the check under its result severity', () => {
    const evidence = '15.5.27 → 15.5.29 · GHSA-2464-fhr4-w9xw';
    const findings = classify([{ id: 'next-cve', status: 'fail', severity: 'low', evidence }, { id: 'supabase-bucket-list', status: 'fail' }]);
    expect(findings.exposed.map(e => e.check.id)).toEqual(['supabase-bucket-list', 'next-cve']);
    expect(agentPrompt('ejemplo.com', 'unknown', findings, 'en')).toContain(`${getCheck('next-cve')!.why.en}\n${evidence}\n`);
  });

  it('leaves out evidence that can hold secrets', () => {
    const prompt = agentPrompt('ejemplo.com', 'nginx', classify(RESULTS), 'es');
    expect(prompt).not.toContain('zq9LEAKED');
    expect(prompt).not.toContain('a@b.c');
  });

  it('includes evidence only for checks whose evidence is a safe capture group', () => {
    const prompt = agentPrompt('ejemplo.com', 'unknown', classify([
      { id: 'hijacked-cdn', status: 'fail', evidence: 'cdn.polyfill.io' },
      { id: 'env-file', status: 'fail', evidence: 'DB_PASSWORD=zq9LEAKED' },
      { id: 'cookie-flags', status: 'fail', evidence: 'zq9COOKIE' },
    ]), 'en');
    const cdn = getCheck('hijacked-cdn')!;
    expect(prompt).toContain(`${cdn.why.en}\ncdn.polyfill.io\n${cdn.fix.generic.en}`);
    expect(prompt).not.toContain('zq9LEAKED');
    expect(prompt).not.toContain('zq9COOKIE');
  });

  it('uses only the generic fix when the server is unknown', () => {
    const prompt = agentPrompt('ejemplo.com', 'unknown', classify([{ id: 'env-file', status: 'fail' }]), 'es');
    expect(prompt).toBe(`GudBot revisó ejemplo.com desde afuera. Arreglá esto en el código del sitio:\n\n1. ${getCheck('env-file')!.title.es}\n${getCheck('env-file')!.why.es}\n${getCheck('env-file')!.fix.generic.es}`);
  });

  it('starts with the improvements when there are no problems', () => {
    const prompt = agentPrompt('ejemplo.com', 'unknown', classify([{ id: 'csp', status: 'fail' }]), 'es');
    expect(prompt).toContain('desde afuera. Arreglá esto en el código del sitio:\n\nMejoras recomendadas:\n\n1. ');
  });

  it('tells how to let the bot in only when the site turned it away', () => {
    const blocked = ['hsts', 'csp'].map((id): CheckResult => ({ id, status: 'unknown', reason: 'blocked' }));
    const prompt = agentPrompt('ejemplo.com', 'unknown', classify([...blocked, { id: 'caa', status: 'fail' }]), 'en');
    expect(prompt.endsWith("allow requests whose User-Agent contains gudbot/ for a while and delete the rule when it's done.")).toBe(true);
    expect(agentPrompt('ejemplo.com', 'unknown', classify(RESULTS), 'en')).not.toContain('gudbot/');
  });
});
