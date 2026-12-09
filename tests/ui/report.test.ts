// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCheck } from '../../src/catalog/index';
import type { CheckResult } from '../../src/shared/types';
import { renderReport, type ReportState } from '../../src/ui/render/report';

const state = (results: CheckResult[], extra: Partial<ReportState> = {}): ReportState => ({
  host: 'ejemplo.com', stacks: ['laravel'], server: 'nginx', bot: 88, results, skippedBundles: 0, ...extra,
});

const render = (s: ReportState, lang: 'es' | 'en' = 'es') => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  renderReport(el, s, lang);
  return el;
};

const BLOCKED_HOME = ['hsts', 'csp', 'x-content-type', 'referrer-policy', 'cookie-flags', 'version-leak']
  .map((id): CheckResult => ({ id, status: 'unknown', reason: 'blocked' }));

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim();

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('renderReport summary', () => {
  it('counts the things in sight', () => {
    const el = render(state([
      { id: 'env-file', status: 'fail' },
      { id: 'ds-store', status: 'fail' },
      { id: 'git-head', status: 'pass' },
    ]));
    expect(text(el.querySelector('.say2'))).toBe('Volví de ejemplo.com. Hay 2 cosas a la vista.');
    expect(el.querySelector('.say2 em')?.textContent).toBe('2 cosas a la vista.');
  });

  it('uses the singular for one thing', () => {
    const el = render(state([{ id: 'env-file', status: 'fail' }]));
    expect(text(el.querySelector('.say2'))).toBe('Volví de ejemplo.com. Hay 1 cosa a la vista.');
  });

  it('says it found nothing in sight and never claims the site is protected', () => {
    const el = render(state([{ id: 'env-file', status: 'pass' }, { id: 'caa', status: 'fail' }]));
    expect(text(el.querySelector('.say2'))).toBe('Volví de ejemplo.com. No encontré nada a la vista. Hay 1 mejora posible.');
    expect(el.textContent).not.toMatch(/protegid/i);
  });

  it('counts only problems and mentions the improvements after them', () => {
    const el = render(state([
      { id: 'env-file', status: 'fail' },
      { id: 'hsts', status: 'fail' },
      { id: 'csp', status: 'fail' },
    ]));
    expect(text(el.querySelector('.say2'))).toBe('Volví de ejemplo.com. Hay 1 cosa a la vista. Y 2 mejoras posibles.');
    expect(el.querySelector('.say2 em')?.textContent).toBe('1 cosa a la vista.');
    expect(text(render(state([{ id: 'hsts', status: 'fail' }, { id: 'csp', status: 'fail' }]), 'en').querySelector('.say2')))
      .toBe("I'm back from ejemplo.com. I found nothing exposed. There are 2 possible improvements.");
  });

  it('speaks English', () => {
    const el = render(state([{ id: 'env-file', status: 'fail' }, { id: 'ds-store', status: 'fail' }]), 'en');
    expect(text(el.querySelector('.say2'))).toBe("I'm back from ejemplo.com. 2 things are exposed.");
    expect(text(render(state([{ id: 'env-file', status: 'fail' }]), 'en').querySelector('.say2')))
      .toBe("I'm back from ejemplo.com. 1 thing is exposed.");
    expect(text(render(state([]), 'en').querySelector('.say2'))).toBe("I'm back from ejemplo.com. I found nothing exposed.");
  });

  it('says it could not see most of the site instead of finding nothing when unverified checks reach the passed ones', () => {
    const blocked = [
      { id: 'env-file', status: 'unknown', reason: 'blocked' },
      { id: 'git-head', status: 'unknown', reason: 'blocked' },
      { id: 'ds-store', status: 'pass' },
      { id: 'svn-entries', status: 'pass' },
    ] satisfies CheckResult[];
    expect(text(render(state(blocked)).querySelector('.say2'))).toBe('Volví de ejemplo.com. No pude ver la mayor parte del sitio.');
    expect(text(render(state(blocked), 'en').querySelector('.say2'))).toBe("I'm back from ejemplo.com. I couldn't see most of the site.");
  });

  it('adds the sentence after the findings when most of the site was unverified', () => {
    const el = render(state([
      { id: 'env-file', status: 'fail' },
      { id: 'git-head', status: 'unknown', reason: 'timeout' },
      { id: 'ds-store', status: 'unknown', reason: 'blocked' },
      { id: 'svn-entries', status: 'pass' },
    ]));
    expect(text(el.querySelector('.say2'))).toBe('Volví de ejemplo.com. Hay 1 cosa a la vista. No pude ver la mayor parte del sitio.');
    expect(el.querySelector('.say2 em')?.textContent).toBe('1 cosa a la vista.');
  });

  it('keeps the usual summary while fewer checks are unverified than passed', () => {
    const el = render(state([
      { id: 'env-file', status: 'unknown', reason: 'blocked' },
      { id: 'ds-store', status: 'pass' },
      { id: 'svn-entries', status: 'pass' },
    ]));
    expect(text(el.querySelector('.say2'))).toBe('Volví de ejemplo.com. No encontré nada a la vista.');
  });

  it('says the site turned the bot away when every home-page check was blocked', () => {
    const results = [...BLOCKED_HOME, { id: 'env-file', status: 'unknown', reason: 'blocked' }, { id: 'spf', status: 'pass' }] satisfies CheckResult[];
    expect(text(render(state(results)).querySelector('.say2')))
      .toBe('Volví de ejemplo.com. El sitio rechazó mis visitas: su firewall no deja pasar bots. Eso no es una falla, pero no pude revisarlo.');
    expect(text(render(state([...results, { id: 'env-local', status: 'fail' }]), 'en').querySelector('.say2')))
      .toBe("I'm back from ejemplo.com. 1 thing is exposed. The site turned my visits away: its firewall doesn't let bots in. That isn't a flaw, but I couldn't check it.");
  });

  it('shows the stack, the number of checks and how they went', () => {
    const el = render(state([
      { id: 'env-file', status: 'fail' },
      { id: 'git-head', status: 'unknown', reason: 'blocked' },
      { id: 'ds-store', status: 'pass' },
    ]));
    expect(el.querySelector('.who .mono')?.textContent).toBe('Laravel + nginx · 3 revisiones · 1 sin verificar · 1 bien');
  });
});

describe('renderReport blocked site', () => {
  it('asks the owner to let the bot in right after the summary when every home-page check was blocked', () => {
    const el = render(state(BLOCKED_HOME));
    const box = el.querySelector('.who + .let');
    expect(text(box?.querySelector('.t'))).toBe('¿Es tuyo? Dejame pasar un rato');
    expect([...box!.querySelectorAll('li')].map(text)).toEqual([
      'En tu firewall o CDN, agregá una regla temporal que permita los pedidos cuyo User-Agent contenga gudbot/.',
      'Mandá otro bot.',
      'Borrá la regla apenas termine: cualquiera puede copiar ese user agent.',
    ]);
    expect(box?.querySelector('li code')?.textContent).toBe('gudbot/');
    expect(text(render(state(BLOCKED_HOME), 'en').querySelector('.let .t'))).toBe('Is it yours? Let me in for a while');
  });

  it('has no box when the home page went through', () => {
    const results = [...BLOCKED_HOME.slice(1), { id: 'hsts', status: 'pass' }, { id: 'env-file', status: 'unknown', reason: 'blocked' }] satisfies CheckResult[];
    expect(render(state(results)).querySelector('.let')).toBeNull();
  });

  it('mentions it in the prompt for the agent', () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(state([...BLOCKED_HOME, { id: 'caa', status: 'fail' }])).querySelector<HTMLButtonElement>('button.all')!.click();
    expect(writeText.mock.calls[0][0]).toContain('User-Agent contenga gudbot/');
  });
});

describe('renderReport strip', () => {
  it('has one segment per security check with a class by status', () => {
    const el = render(state([
      { id: 'ds-store', status: 'pass' },
      { id: 'env-file', status: 'fail' },
      { id: 'git-head', status: 'unknown' },
      { id: 'caa', status: 'fail' },
      { id: 'ai-llms-txt', status: 'info', evidence: 'absent' },
    ]));
    const segments = [...el.querySelectorAll('.strip > i')];
    expect(segments).toHaveLength(4);
    expect(segments.map(s => s.className)).toEqual(['x', 'q', '', '']);
    expect(segments.map(s => s.getAttribute('title'))).toEqual(['env-file', 'git-head', 'ds-store', 'caa'].map(id => getCheck(id)!.name.es));
    expect((el.querySelector('.strip') as HTMLElement).style.gridTemplateColumns).toBe('');
  });
});

describe('renderReport findings', () => {
  it('opens fails sorted from critical to low with the fix for the detected server', () => {
    const el = render(state([
      { id: 'metrics', status: 'fail' },
      { id: 'ds-store', status: 'fail' },
      { id: 'env-file', status: 'fail', evidence: 'APP_KEY=••••' },
      { id: 'svn-entries', status: 'fail' },
    ]));
    const items = [...el.querySelectorAll('.item')];
    expect(items.map(i => i.querySelector('.tag')?.textContent)).toEqual(['CRÍTICO', 'ALTO', 'MEDIO', 'BAJO']);
    const env = items[0];
    expect(env.querySelector('.t')?.textContent).toContain(getCheck('env-file')!.title.es);
    expect(env.textContent).toContain(getCheck('env-file')!.why.es);
    expect(env.textContent).toContain('APP_KEY=••••');
    expect(env.textContent).toContain(getCheck('env-file')!.fix.generic.es);
    expect(env.textContent).toContain('Arreglo para nginx');
    expect(env.querySelectorAll('.code')).toHaveLength(1);
    expect(env.querySelector('.code pre')?.textContent).toBe(getCheck('env-file')!.fix.nginx);
  });

  it('falls back to the generic fix without a snippet for the server', () => {
    const el = render(state([{ id: 'env-file', status: 'fail' }], { server: 'unknown' }));
    expect(el.querySelector('.item .code pre')?.textContent).toBe(getCheck('env-file')!.fix.generic.es);
  });

  it('keeps multi-line snippets intact', () => {
    const el = render(state([{ id: 'env-file', status: 'fail' }], { server: 'caddy' }));
    expect(el.querySelector('.item .code pre')?.textContent).toBe(getCheck('env-file')!.fix.caddy);
  });

  it('inserts evidence and subject as text, never as HTML', () => {
    const el = render(state([
      { id: 'env-file', status: 'fail', evidence: '<img src=x onerror=alert(1)>' },
      { id: 'supabase-table-readable', status: 'fail', subject: '<b>profiles</b>' },
    ]));
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('.item b')).toBeNull();
    expect(el.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(el.textContent).toContain('<b>profiles</b>');
  });

  it('folds unknown and passing checks with their counts', () => {
    const el = render(state([
      { id: 'env-file', status: 'unknown', reason: 'timeout' },
      { id: 'git-head', status: 'unknown', reason: 'blocked' },
      { id: 'ds-store', status: 'unknown' },
      { id: 'svn-entries', status: 'pass' },
    ]));
    const folds = [...el.querySelectorAll('details')];
    expect(folds).toHaveLength(2);
    expect(folds.every(f => !f.open)).toBe(true);
    expect(text(folds[0].querySelector('summary'))).toMatch(/^3 sin verificar/);
    expect([...folds[0].querySelectorAll('.ia')].map(r => [...r.children].map(c => c.textContent))).toEqual([
      [getCheck('env-file')!.name.es, 'tardó demasiado'],
      [getCheck('git-head')!.name.es, 'bloqueado'],
      [getCheck('ds-store')!.name.es, 'no se pudo saber'],
    ]);
    expect([...folds[1].querySelectorAll('.ia')].map(r => [...r.children].map(c => c.textContent)))
      .toEqual([[getCheck('svn-entries')!.name.es]]);
    expect(folds[0].textContent).toContain('tardó demasiado');
    expect(folds[0].textContent).toContain('bloqueado');
    expect(folds[0].textContent).toContain('no se pudo saber');
    expect(text(folds[1].querySelector('summary'))).toMatch(/^1 bien/);
    expect(folds[1].textContent).not.toContain(getCheck('svn-entries')!.title.es);
    expect(el.querySelectorAll('.item')).toHaveLength(0);
  });

  it('lists info-severity fails as open recommended improvements after the problems, with their fixes and no tag', () => {
    const el = render(state([{ id: 'security-txt', status: 'fail' }, { id: 'env-file', status: 'fail' }, { id: 'hsts', status: 'fail' }]));
    expect(el.querySelectorAll('details')).toHaveLength(0);
    const children = [...el.querySelector('.sheet')!.children];
    const heading = children.findIndex(c => c.classList.contains('sec'));
    expect(text(children[heading])).toBe('Mejoras recomendadas');
    const items = children.filter(c => c.classList.contains('item'));
    expect(children.indexOf(items[0])).toBeLessThan(heading);
    const improvements = items.slice(1);
    expect(improvements.map(i => children.indexOf(i) > heading)).toEqual([true, true]);
    expect(improvements.map(i => i.querySelector('.tag'))).toEqual([null, null]);
    expect(improvements[0].textContent).toContain(getCheck('security-txt')!.title.es);
    expect(improvements[1].querySelector('.code pre')?.textContent).toBe(getCheck('hsts')!.fix.nginx);
    expect(improvements[1].querySelector('.code button')).not.toBeNull();
  });

  it.each(['hsts', 'csp', 'frame-ancestors', 'x-content-type', 'referrer-policy', 'version-leak'])('treats a missing %s as an improvement, not a problem', id => {
    expect(getCheck(id)!.severity).toBe('info');
  });
});

describe('renderReport AI section', () => {
  it('lists info results in the AI section, translated, without counting them above', () => {
    const el = render(state([
      { id: 'ai-robots', status: 'info', evidence: 'no_rules' },
      { id: 'ai-ua-gptbot', status: 'info', evidence: 'allowed' },
      { id: 'ai-llms-txt', status: 'info', evidence: 'absent' },
      { id: 'ai-sitemap', status: 'info', evidence: 'mystery' },
    ]));
    expect(text(el.querySelector('.say2'))).toBe('Volví de ejemplo.com. No encontré nada a la vista.');
    expect(el.querySelector('.sec')?.firstChild?.textContent).toBe('Y con los bots de IA');
    expect(el.querySelector('.sec span')?.textContent).toBe('informativo, no cuenta arriba');
    const rows = [...el.querySelectorAll('.ia')].map(r => [...r.children].map(c => c.textContent));
    const name = (id: string) => getCheck(id)!.name.es;
    expect(rows).toEqual([
      [name('ai-robots'), 'no les dice nada'],
      [name('ai-ua-gptbot'), 'entra sin bloqueo'],
      [name('ai-llms-txt'), 'no existe'],
      [name('ai-sitemap'), getCheck('ai-sitemap')!.title.es],
    ]);
  });

  it('names the blocked bots from robots.txt', () => {
    const el = render(state([{ id: 'ai-robots', status: 'info', evidence: 'blocks:GPTBot,ClaudeBot' }]), 'en');
    expect(el.querySelector('.ia span:last-child')?.textContent).toBe('blocks GPTBot, ClaudeBot');
  });

  it('lists an unknown AI check in the AI section, not in the security folds', () => {
    const el = render(state([
      { id: 'ai-llms-txt', status: 'unknown', reason: 'blocked' },
      { id: 'env-file', status: 'pass' },
    ]));
    expect([...el.querySelectorAll('.ia')].map(r => [...r.children].map(c => c.textContent)))
      .toContainEqual([getCheck('ai-llms-txt')!.name.es, 'no se pudo comprobar']);
    expect(el.querySelectorAll('.strip > i')).toHaveLength(1);
    expect(el.textContent).not.toContain('sin verificar');
    expect(el.querySelector('.who .mono')?.textContent).toBe('Laravel + nginx · 1 revisión · 1 bien');
  });
});

describe('renderReport footer and controls', () => {
  it('ends with the bot notice', () => {
    const el = render(state([]));
    const bye = el.querySelector('.sheet > :last-child');
    expect(bye?.classList.contains('bye')).toBe(true);
    expect(bye?.textContent).toBe('Soy un bot simple: solo veo lo que se ve desde afuera. Que yo no encuentre nada no significa que tu sitio sea seguro. Si manejás pagos o datos de usuarios, sumá una auditoría de verdad.');
    expect(render(state([]), 'en').querySelector('.bye')?.textContent).toBe("I'm a simple bot: I only see what's visible from outside. Me finding nothing doesn't mean your site is secure. If you handle payments or user data, get a real audit.");
  });

  it('says how many scripts were not checked', () => {
    expect(render(state([], { skippedBundles: 3 })).textContent).toContain('No revisé 3 scripts de terceros o extra.');
    expect(render(state([], { skippedBundles: 1 }), 'en').textContent).toContain("I didn't check 1 third-party or extra script.");
    expect(render(state([])).textContent).not.toContain('No revisé');
  });

  it('re-renders in another language from the same state', () => {
    const s = state([{ id: 'env-file', status: 'fail' }]);
    const el = render(s);
    renderReport(el, s, 'en');
    expect(text(el.querySelector('.say2'))).toBe("I'm back from ejemplo.com. 1 thing is exposed.");
    expect(el.querySelector('.item .tag')?.textContent).toBe('CRITICAL');
    expect(el.querySelectorAll('.sheet')).toHaveLength(1);
  });

  it('copies the snippet and confirms for a moment', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const el = render(state([{ id: 'env-file', status: 'fail' }]));
    const button = el.querySelector<HTMLButtonElement>('.item .code button')!;
    button.click();
    expect(writeText).toHaveBeenCalledWith(getCheck('env-file')!.fix.nginx);
    await vi.advanceTimersByTimeAsync(0);
    expect(button.textContent).toBe('Copiado');
    await vi.advanceTimersByTimeAsync(1500);
    expect(button.textContent).toBe('Copiar');
    vi.useRealTimers();
  });

  it('copies every problem and improvement as one prompt for the agent', async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const el = render(state([{ id: 'env-file', status: 'fail', evidence: 'APP_KEY=zq9LEAKED' }, { id: 'hsts', status: 'fail' }]));
    const button = el.querySelector<HTMLButtonElement>('.who button.all')!;
    expect(button.textContent).toBe('Copiar todo para tu agente');
    button.click();
    const prompt = writeText.mock.calls[0][0];
    expect(prompt).toMatch(/^GudBot revisó ejemplo\.com desde afuera\./);
    expect(prompt).toContain(getCheck('hsts')!.title.es);
    expect(prompt).not.toContain('zq9LEAKED');
    await vi.waitFor(() => expect(button.textContent).toBe('Copiado'));
  });

  it('has no copy-all button when there is nothing to fix', () => {
    expect(render(state([{ id: 'env-file', status: 'pass' }])).querySelector('button.all')).toBeNull();
  });

  it('copies the generic fix when there is no snippet', () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const el = render(state([{ id: 'env-file', status: 'fail' }], { server: 'unknown' }));
    el.querySelector<HTMLButtonElement>('.item .code button')!.click();
    expect(writeText).toHaveBeenCalledWith(getCheck('env-file')!.fix.generic.es);
  });

  it('says when copying fails', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => { throw new Error('denied'); }) }, configurable: true });
    const el = render(state([{ id: 'env-file', status: 'fail' }]), 'en');
    const button = el.querySelector<HTMLButtonElement>('.item .code button')!;
    button.click();
    await vi.waitFor(() => expect(button.textContent).toBe("Couldn't copy"));
  });
});
