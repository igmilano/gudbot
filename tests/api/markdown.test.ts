import { describe, expect, it } from 'vitest';
import { reportMarkdown } from '../../src/api/markdown';
import { handleReadReport } from '../../src/api/report';
import { REPORT_PREFIX } from '../../src/shared/keys';
import type { CheckResult, Env, StoredReport } from '../../src/shared/types';
import { getCheck } from '../../src/catalog/index';
import { memoryKv } from '../helpers/kv';

const ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const REPORT: StoredReport = {
  host: 'ejemplo.com', stacks: ['laravel', 'php'], server: 'nginx', bot: 88, skippedBundles: 2,
  createdAt: '2026-11-21T12:00:00.000Z',
  results: [
    { id: 'git-head', status: 'pass' },
    { id: 'env-file', status: 'fail' },
    { id: 'dmarc', status: 'unknown', reason: 'timeout' },
    { id: 'ai-robots', status: 'info', evidence: 'blocks:GPTBot,CCBot' },
  ],
};

function setup() {
  const kv = memoryKv();
  kv.store.set(REPORT_PREFIX + ID, JSON.stringify(REPORT));
  const env: Env = { KV: kv as unknown as KVNamespace, TURNSTILE_SECRET: 't', TOKEN_SECRET: 's' };
  return env;
}

const read = (path: string, headers: Record<string, string> = {}) =>
  handleReadReport(new Request(`https://gudbot.test/api/report/${path}`, { headers }), setup());

describe('reportMarkdown', () => {
  it('renders the summary, findings with fixes, folds and AI section from catalog texts', () => {
    const md = reportMarkdown(REPORT, 'en');
    const env = getCheck('env-file')!;
    expect(md).toContain('# GudBot · ejemplo.com');
    expect(md).toContain("I'm back from ejemplo.com. 1 thing is exposed.");
    expect(md).toContain('Laravel + PHP + nginx · 3 checks · 1 unverified · 1 fine');
    expect(md).toContain('November 21, 2026 at 12:00 PM UTC');
    expect(md).toContain(`## [${env.severity === 'critical' ? 'CRITICAL' : 'HIGH'}] ${env.title.en}`);
    expect(md).toContain(env.why.en);
    expect(md).toContain(env.fix.generic.en);
    expect(md).toContain(`Fix for nginx:\n\n\`\`\`\n${env.fix.nginx}\n\`\`\``);
    expect(md).toContain(`## 1 unverified\n\n- ${getCheck('dmarc')!.name.en}: took too long`);
    expect(md).toContain(`## 1 fine\n\n- ${getCheck('git-head')!.name.en}`);
    expect(md).toContain('## And with AI bots (informative, not counted above)\n\n- robots.txt and AI bots: blocks GPTBot, CCBot');
    expect(md).toContain("I didn't check 2 third-party or extra scripts.");
    expect(md).toContain("> I'm a simple bot");
  });

  it('speaks Spanish', () => {
    const md = reportMarkdown(REPORT, 'es');
    expect(md).toContain('Volví de ejemplo.com. Hay 1 cosa a la vista.');
    expect(md).toContain(getCheck('env-file')!.why.es);
  });

  it('puts the improvements after the problems under the same group title as the page', () => {
    const md = reportMarkdown({ ...REPORT, results: [...REPORT.results, { id: 'hsts', status: 'fail' }] }, 'es');
    expect(md).toContain('Volví de ejemplo.com. Hay 1 cosa a la vista. Y 1 mejora posible.');
    const heading = md.indexOf('## Mejoras recomendadas');
    expect(heading).toBeGreaterThan(md.indexOf(getCheck('env-file')!.title.es));
    expect(md.indexOf(`### ${getCheck('hsts')!.title.es}`)).toBeGreaterThan(heading);
    expect(heading).toBeLessThan(md.indexOf('## 1 sin verificar'));
  });

  it('never reads as clean when most checks could not be verified', () => {
    const md = reportMarkdown({ ...REPORT, results: [{ id: 'dmarc', status: 'unknown', reason: 'blocked' }] }, 'en');
    expect(md).toContain("I'm back from ejemplo.com. I couldn't see most of the site.");
    expect(md).not.toContain('I found nothing exposed');
  });

  it('says the site turned the bot away and how to let it in when every home-page check was blocked', () => {
    const results = ['hsts', 'csp', 'cookie-flags'].map((id): CheckResult => ({ id, status: 'unknown', reason: 'blocked' }));
    const md = reportMarkdown({ ...REPORT, results }, 'es');
    expect(md).toContain('Volví de ejemplo.com. El sitio rechazó mis visitas: su firewall no deja pasar bots. Eso no es una falla, pero no pude revisarlo.');
    expect(md).not.toContain('No pude ver la mayor parte del sitio.');
    expect(md).toContain([
      '## ¿Es tuyo? Dejame pasar un rato', '',
      '1. En tu firewall o CDN, agregá una regla temporal que permita los pedidos cuyo User-Agent contenga `gudbot/`.',
      '2. Mandá otro bot.',
      '3. Borrá la regla apenas termine: cualquiera puede copiar ese user agent.', '',
    ].join('\n'));
    expect(md.indexOf('## ¿Es tuyo?')).toBeLessThan(md.indexOf('## 3 sin verificar'));
  });

  it('has no let-me-in section when the home page went through', () => {
    expect(reportMarkdown(REPORT, 'en')).not.toContain('Let me in');
  });
});

describe('handleReadReport as Markdown', () => {
  it('answers <id>.md with Markdown, private and not indexed', async () => {
    const res = await read(`${ID}.md`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
    expect(await res.text()).toContain("I'm back from ejemplo.com.");
  });

  it('answers Accept: text/markdown with Markdown and picks the language from ?lang or Accept-Language', async () => {
    const accepted = await read(ID, { Accept: 'text/markdown', 'Accept-Language': 'es-AR,es;q=0.9' });
    expect(accepted.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(await accepted.text()).toContain('Volví de ejemplo.com.');
    expect(await (await read(`${ID}.md?lang=es`, { 'Accept-Language': 'en' })).text()).toContain('Volví de ejemplo.com.');
  });

  it('keeps JSON as the default and 404 for unknown ids', async () => {
    expect((await read(ID)).headers.get('content-type')).toBe('application/json');
    const missing = await read('BBBBBBBBBBBBBBBBBBBBBB.md');
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'not_found' });
    expect((await read('.md')).status).toBe(404);
  });
});
