// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Stats } from '../../src/shared/types';
import { botSvg } from '../../src/shared/bot';
import { formatCountdown, setLang } from '../../src/ui/i18n';
import { renderHangar } from '../../src/ui/render/hangar';
import { mountHome, onSubmit } from '../../src/ui/main';

const NOW = new Date('2026-11-21T20:48:00Z');
// The DOM serializes self-closing <rect/> as <rect></rect>.
const asDom = (html: string) => { const box = document.createElement('div'); box.innerHTML = html; return box.innerHTML; };
const stats = (used: number): Stats => ({ day: '2026-11-21', used, total: 4830, limit: 300, resetsAt: '2026-11-22T00:00:00Z' });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(NOW);
  setLang('es');
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('renderHangar', () => {
  it('shows used slots empty, the next bot highlighted and the rest waiting', () => {
    const el = document.createElement('div');
    renderHangar(el, stats(88));
    const slots = el.querySelectorAll('.bots > i');
    expect(slots).toHaveLength(300);
    expect(el.querySelectorAll('.bots > i.gone')).toHaveLength(88);
    const me = el.querySelectorAll('.bots > i.me');
    expect(me).toHaveLength(1);
    expect(slots[88].classList.contains('me')).toBe(true);
    expect(slots[88].innerHTML).toBe(asDom(botSvg(88, { ink: true })));
    expect(el.querySelectorAll('.bots > i:not(.gone):not(.me) > svg')).toHaveLength(211);
    expect(slots[89].innerHTML).toBe(asDom(botSvg(89)));
  });

  it('shows the remaining count, the historic total and the reset line', () => {
    const el = document.createElement('div');
    renderHangar(el, stats(88));
    expect(el.querySelector('.h b')?.textContent).toBe('Quedan 212 bots por hoy');
    expect(el.querySelector('.h .mono')?.textContent).toBe('4.830 sitios revisados');
    expect(el.querySelector('.f')?.textContent).toMatch(/^Hay 300 bots por día\. Se renuevan a las? \d\d:\d\d \(GMT[+-]?[\d:]*\)\.$/);
  });

  it('labels the grid with the count instead of exposing every slot', () => {
    const el = document.createElement('div');
    renderHangar(el, stats(88));
    const grid = el.querySelector('.bots');
    expect(grid?.getAttribute('role')).toBe('img');
    expect(grid?.getAttribute('aria-label')).toBe('Quedan 212 bots por hoy');
  });

  it('shows the countdown and no highlighted bot when the day is used up', () => {
    const el = document.createElement('div');
    renderHangar(el, stats(300));
    expect(el.querySelectorAll('.bots > i.me')).toHaveLength(0);
    expect(el.querySelectorAll('.bots > i.gone')).toHaveLength(300);
    expect(el.querySelector('.h b')?.textContent).toBe(formatCountdown(3 * 3_600_000 + 12 * 60_000, 'es'));
    expect(el.querySelector('.h b')?.textContent).toBe('Vuelven en 3 h 12 min');
    expect(el.querySelector('.h .mono')?.textContent).toBe('4.830 sitios revisados');
  });

  it('re-renders in the current language', () => {
    const el = document.createElement('div');
    renderHangar(el, stats(88));
    setLang('en');
    renderHangar(el, stats(88));
    expect(el.querySelector('.h b')?.textContent).toBe('212 bots left today');
    expect(el.querySelector('.h .mono')?.textContent).toBe('4,830 sites checked');
  });

  it('uses the limit from the stats', () => {
    const el = document.createElement('div');
    renderHangar(el, { ...stats(10), limit: 50 });
    expect(el.querySelectorAll('.bots > i')).toHaveLength(50);
    expect(el.querySelector('.h b')?.textContent).toBe('Quedan 40 bots por hoy');
  });

  it('says the counter is unavailable instead of showing a number', () => {
    const el = document.createElement('div');
    renderHangar(el, null);
    expect(el.querySelector('.h b')?.textContent).toBe('Contador no disponible por ahora');
    expect(el.querySelector('.h .mono')?.textContent).toBe('');
    expect(el.textContent).not.toMatch(/\d/);
  });

  it('dims every slot when the count is unknown', () => {
    const el = document.createElement('div');
    renderHangar(el, null);
    const slots = el.querySelectorAll('.bots > i');
    expect(slots.length).toBeGreaterThan(0);
    expect(el.querySelectorAll('.bots > i.idle')).toHaveLength(slots.length);
    expect(el.querySelectorAll('.bots > i.me, .bots > i.gone, .bots > i.hop')).toHaveLength(0);
    expect(el.querySelector('.bots')?.getAttribute('aria-label')).toBe('Contador no disponible por ahora');
    expect(el.querySelector<HTMLElement>('.f')?.hidden).toBe(true);
  });
});

describe('mountHome', () => {
  const mount = async (getStats: () => Promise<Stats>) => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    await mountHome(root, { getStats });
    const host = root.querySelector<HTMLInputElement>('input[name="host"]')!;
    const consent = root.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const send = root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const type = (value: string) => { host.value = value; host.dispatchEvent(new Event('input')); };
    const check = (on: boolean) => { consent.checked = on; consent.dispatchEvent(new Event('change')); };
    return { root, host, consent, send, type, check };
  };

  it('renders the home screen texts', async () => {
    const { root } = await mount(async () => stats(88));
    expect(root.querySelector('h1')?.textContent).toBe('Mandá un bot bueno antes de que lleguen los malos.');
    expect(root.querySelector('h1 em')?.textContent).toBe('los malos.');
    expect(root.textContent).toContain('Revisión básica. No reemplaza una auditoría.');
    expect(root.textContent).toContain('Es mi sitio o tengo permiso para revisarlo');
    expect(root.querySelector<HTMLInputElement>('input[name="host"]')?.placeholder).toBe('tusitio.com');
    expect(root.querySelector('.hang .h b')?.textContent).toBe('Quedan 212 bots por hoy');
    expect(root.querySelector('.go i')?.innerHTML).toBe(asDom(botSvg(88, { ink: true })));
  });

  it('enables the button only with consent and a host', async () => {
    const { send, type, check } = await mount(async () => stats(88));
    expect(send.disabled).toBe(true);
    type('ejemplo.com');
    expect(send.disabled).toBe(true);
    check(true);
    expect(send.disabled).toBe(false);
    type('   ');
    expect(send.disabled).toBe(true);
  });

  it('keeps the button disabled when the day is used up', async () => {
    const { root, send, type, check } = await mount(async () => stats(300));
    type('ejemplo.com');
    check(true);
    expect(send.disabled).toBe(true);
    expect(root.querySelector('.hang .h b')?.textContent).toBe('Vuelven en 3 h 12 min');
  });

  it('shows the counter as unavailable when stats fail and still allows sending', async () => {
    const { root, send, type, check } = await mount(async () => { throw new Error('down'); });
    type('ejemplo.com');
    check(true);
    expect(send.disabled).toBe(false);
    expect(root.querySelector('.hang .h b')?.textContent).toBe('Contador no disponible por ahora');
    expect(root.querySelector('.go i')?.innerHTML).toBe(asDom(botSvg(0, { ink: true })));
  });

  it('shows the first ink bot on the button while stats load', async () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    const pending = mountHome(root, { getStats: () => new Promise<Stats>(() => {}) });
    expect(root.querySelector('.go i')?.innerHTML).toBe(asDom(botSvg(0, { ink: true })));
    void pending;
  });

  it('refetches the stats once the quota resets', async () => {
    const getStats = vi.fn<() => Promise<Stats>>()
      .mockResolvedValueOnce(stats(300))
      .mockResolvedValueOnce({ ...stats(0), day: '2026-11-22', resetsAt: '2026-11-23T00:00:00Z' });
    const { root } = await mount(getStats);
    expect(root.querySelector('.hang .h b')?.textContent).toBe('Vuelven en 3 h 12 min');
    await vi.advanceTimersByTimeAsync(3 * 3_600_000 + 12 * 60_000 - 1);
    expect(getStats).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(getStats).toHaveBeenCalledTimes(2);
    expect(root.querySelector('.hang .h b')?.textContent).toBe('Quedan 300 bots por hoy');
    expect(root.querySelector('.go i')?.innerHTML).toBe(asDom(botSvg(0, { ink: true })));
  });

  it('does not schedule a refetch while bots are left', async () => {
    const getStats = vi.fn(async () => stats(88));
    await mount(getStats);
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    expect(getStats).toHaveBeenCalledTimes(1);
  });

  it('switches language without reloading or losing the typed host', async () => {
    const { root, host, type } = await mount(async () => stats(88));
    type('ejemplo.com');
    root.querySelector<HTMLButtonElement>('button[data-lang="en"]')!.click();
    expect(root.querySelector('h1')?.textContent).toBe('Send a good bot before the bad ones show up.');
    expect(root.querySelector('.hang .h b')?.textContent).toBe('212 bots left today');
    expect(root.querySelector('button[type="submit"]')?.textContent).toBe('Send bot');
    expect(root.querySelector('button[data-lang="en"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem('lang')).toBe('en');
    expect(host.value).toBe('ejemplo.com');
  });

  it('hands the trimmed host to the submit handler', async () => {
    const handler = vi.fn();
    onSubmit(handler);
    const { root, type, check } = await mount(async () => stats(88));
    type(' ejemplo.com ');
    check(true);
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(handler).toHaveBeenCalledWith('ejemplo.com', '');
  });
});
