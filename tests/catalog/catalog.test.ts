import { describe, expect, it } from 'vitest';
import { CATALOG, getCheck, headerChecks, planBatches } from '../../src/catalog';

describe('catalog', () => {
  it('has unique ids', () => expect(new Set(CATALOG.map(c => c.id)).size).toBe(CATALOG.length));

  it('has texts in both languages and no em dash', () => {
    for (const c of CATALOG) for (const t of [c.title, c.why, c.fix.generic]) {
      expect(t.es.length).toBeGreaterThan(0); expect(t.en.length).toBeGreaterThan(0);
      expect(t.es + t.en).not.toContain('—');
    }
  });

  it('speaks as the bot, in the first person singular', () => {
    for (const c of CATALOG) for (const t of [c.title, c.why, c.fix.generic]) {
      expect(t.es, c.id).not.toMatch(/\b(?:Mostramos|Comprobamos|Revisamos|Encontramos)\b/);
      expect(t.en, c.id).not.toMatch(/\b[Ww]e\b/);
    }
  });

  it('gives every check a short neutral name in both languages', () => {
    for (const c of CATALOG) for (const lang of ['es', 'en'] as const) {
      const name = c.name[lang];
      expect(name.trim(), `${c.id} ${lang}`).not.toBe('');
      expect(name.length, `${c.id} ${lang}`).toBeLessThanOrEqual(40);
      expect(name, `${c.id} ${lang}`).not.toMatch(/\.$/);
      expect(name, `${c.id} ${lang}`).not.toContain('—');
      expect(name, `${c.id} ${lang}`).not.toBe(c.title[lang]);
    }
  });

  it('has unique names per language', () => {
    for (const lang of ['es', 'en'] as const)
      expect(new Set(CATALOG.map(c => c.name[lang])).size, lang).toBe(CATALOG.length);
  });

  it('gives critical and high http checks a content matcher', () => {
    for (const c of CATALOG) if (c.probe.kind === 'http' && c.section === 'security' && ['critical', 'high'].includes(c.severity))
      expect(c.match?.bodyRegex ?? c.match?.header).toBeTruthy();
  });

  it('runs every regex in linear-looking time on adversarial input', () => {
    const units = ['a', ' ', '\n', '=', '<', '/', 'a=', 'a; ', '1', 'a/1', '1.', '\t'];
    const inputs = (size: number) => units.map(unit => unit.repeat(Math.ceil(size / unit.length)).slice(0, size));
    const bodyInputs = inputs(4096);
    const headerInputs = inputs(8192);
    const bestOf3 = (regex: RegExp, input: string) => {
      let best = Infinity;
      for (let i = 0; i < 3; i++) {
        const start = performance.now();
        regex.exec(input);
        best = Math.min(best, performance.now() - start);
      }
      return best;
    };
    for (const c of CATALOG) {
      const regexes: [RegExp, string[]][] = [];
      if (c.match?.bodyRegex) regexes.push([new RegExp(c.match.bodyRegex, 'm'), bodyInputs]);
      for (const h of [...[c.match?.header ?? []].flat(), ...(c.match?.anyHeader ?? [])])
        if (h.regex) regexes.push([new RegExp(h.regex, 'i'), headerInputs]);
      for (const [regex, samples] of regexes) for (const input of samples)
        expect(bestOf3(regex, input), `${c.id} ${regex} on ${JSON.stringify(input.slice(0, 3))}`).toBeLessThan(5);
    }
  });

  it('runs the cheap, strictly matched Laravel checks on any PHP site', () => {
    for (const id of ['laravel-log', 'laravel-ignition']) {
      expect(planBatches(['php'], 'example.com').flat(), id).toContain(id);
      expect(planBatches([], 'example.com').flat(), id).not.toContain(id);
    }
    expect(planBatches(['php'], 'example.com').flat()).not.toContain('laravel-telescope');
  });

  it('ranks open database panels high and an open WordPress installer critical', () => {
    expect(getCheck('phpmyadmin')!.severity).toBe('high');
    expect(getCheck('adminer')!.severity).toBe('high');
    expect(getCheck('wp-install')!.severity).toBe('critical');
    expect(getCheck('wp-setup-config')!.severity).toBe('critical');
  });

  it('planBatches chunks by 10 and excludes checks for other stacks', () => {
    const b = planBatches(['laravel'], 'example.com');
    expect(b.every(x => x.length <= 10)).toBe(true);
    expect(b.flat()).toContain('env-file');
    for (const id of b.flat()) { const s = getCheck(id)!.stacks; expect(s[0] === '*' || (s as string[]).includes('laravel')).toBe(true); }
  });

  it('skips mail and CAA checks on subdomains of hosting platforms', () => {
    const dns = ['spf', 'dmarc', 'caa'];
    for (const host of ['mysite.pages.dev', 'www.MySite.Vercel.app', 'user.github.io']) {
      expect(planBatches([], host).flat().filter(id => dns.includes(id)), host).toEqual([]);
    }
    for (const host of ['example.com', 'pages.dev', 'notpages.dev']) {
      expect(planBatches([], host).flat(), host).toEqual(expect.arrayContaining(dns));
    }
  });

  it('skips the https checks on top-level domains browsers already force to https', () => {
    const https = ['https-redirect', 'hsts'];
    const selected = (host: string) => [...planBatches([], host).flat(), ...headerChecks([], host).map(c => c.id)];
    for (const host of ['mysite.dev', 'shop.example.app', 'mysite.pages.dev']) {
      expect(selected(host).filter(id => https.includes(id)), host).toEqual([]);
    }
    for (const host of ['example.com', 'example.com.ar', 'devices.io']) {
      expect(selected(host), host).toEqual(expect.arrayContaining(https));
    }
  });
});
