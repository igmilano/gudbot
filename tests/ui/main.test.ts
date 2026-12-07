// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCheck, planBatches } from '../../src/catalog/index';
import type { CheckResult, StartOk, Stats } from '../../src/shared/types';
import type { Api, ApiError } from '../../src/ui/api';
import { setLang } from '../../src/ui/i18n';
import { mountApp } from '../../src/ui/main';
import { batchPath, renderProgress } from '../../src/ui/render/progress';

const STATS: Stats = { day: '2026-11-21', used: 88, total: 4830, limit: 300, resetsAt: '2026-11-22T00:00:00Z' };
const PLAN = planBatches([], 'example.com');

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

function startOk(): StartOk {
  return {
    token: 'tok', host: 'ejemplo.com', page: 'https://ejemplo.com/', stacks: [], server: 'nginx', batches: PLAN.length, bot: 88,
    headerResults: [], bundles: [], skippedBundles: 0, stats: { ...STATS, used: 89, total: 4831 },
  };
}

function fakeApi(overrides: Partial<Api> = {}): Api {
  return {
    getStats: vi.fn(async () => STATS),
    startScan: vi.fn(async () => startOk()),
    runBatchCall: vi.fn(async (_t: string, index: number) => ({
      results: PLAN[index].map((id): CheckResult => ({ id, status: id === 'env-file' ? 'fail' : 'pass' })),
    })),
    fetchBundle: vi.fn(async () => ({ text: '<html></html>', hasMap: false })),
    probeBackends: vi.fn(async () => ({ results: [] })),
    checkVersions: vi.fn(async () => ({ results: [] })),
    ...overrides,
  };
}

async function mount(api: Api) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  await mountApp(root, api);
  return root;
}

function submit(root: HTMLElement, host = 'ejemplo.com') {
  const input = root.querySelector<HTMLInputElement>('input[name="host"]')!;
  input.value = host;
  input.dispatchEvent(new Event('input'));
  root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
}

const settle = () => new Promise(r => setTimeout(r, 0));

beforeEach(() => setLang('es'));
afterEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('renderProgress', () => {
  it('draws one stop per step with the bot at the current one', () => {
    const el = document.createElement('div');
    renderProgress(el, 'ejemplo.com', 2, 8, 88, 'GET /storage/logs/laravel.log');
    const stops = [...el.querySelectorAll('.trk > i')];
    expect(stops).toHaveLength(8);
    expect(stops.map(s => s.className)).toEqual(['done', 'done', 'at', '', '', '', '', '']);
    expect(stops[2].querySelector('u svg')).not.toBeNull();
    expect(el.querySelector('.now')?.textContent).toBe('Tanda 3 de 8 en ejemplo.com');
    expect(el.querySelector('.now')?.getAttribute('aria-live')).toBe('polite');
    expect(el.querySelector('.path')?.textContent).toBe('GET /storage/logs/laravel.log');
  });

  it('keeps the live region between updates', () => {
    const el = document.createElement('div');
    renderProgress(el, 'ejemplo.com', 0, 3, 88, 'GET /.env');
    const now = el.querySelector('.now');
    renderProgress(el, 'ejemplo.com', 1, 3, 88);
    expect(el.querySelector('.now')).toBe(now);
    expect(now?.textContent).toBe('Tanda 2 de 3 en ejemplo.com');
    expect(el.querySelector<HTMLElement>('.path')?.hidden).toBe(true);
  });

  it('says where the bot is heading before the scan starts', () => {
    const el = document.createElement('div');
    renderProgress(el, 'ejemplo.com', 0, 0, 88);
    expect(el.querySelector('.now')?.textContent).toBe('Saliendo hacia ejemplo.com');
    expect(el.querySelectorAll('.trk > i.at')).toHaveLength(1);
  });

  it('labels a batch by the request of its first check', () => {
    const plan = [['env-file'], ['caa']];
    expect(batchPath(plan, 0)).toBe(`GET ${(getCheck('env-file')!.probe as { path: string }).path}`);
    expect(batchPath(plan, 1)).toBe('DNS CAA');
    expect(batchPath(plan, 2)).toBeUndefined();
  });
});

describe('scan flow', () => {
  it('shows progress while batches run and then the report', async () => {
    const gate = deferred<void>();
    const api = fakeApi({
      runBatchCall: vi.fn(async (_t: string, index: number) => {
        if (index === 0) await gate.promise;
        return { results: PLAN[index].map((id): CheckResult => ({ id, status: id === 'env-file' ? 'fail' : 'pass' })) };
      }),
    });
    const root = await mount(api);
    submit(root);
    await settle();
    expect(root.querySelector('.now')?.textContent).toBe(`Tanda 1 de ${PLAN.length + 1} en ejemplo.com`);
    expect(root.querySelector('.path')?.textContent).toBe(batchPath(PLAN, 0));
    gate.resolve();
    await vi.waitFor(() => expect(root.querySelector('.sheet')).not.toBeNull());
    expect(root.querySelector('.say2')?.textContent).toContain('Hay 1 cosa a la vista.');
    expect(document.activeElement).toBe(root.querySelector('.say2'));
    expect(root.querySelector<HTMLInputElement>('.field.compact input')?.value).toBe('ejemplo.com');
    expect(root.querySelector('.field.compact button')?.textContent).toBe('Mandar otro');
  });

  it('switches the report language without calling the API again', async () => {
    const api = fakeApi();
    const root = await mount(api);
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.sheet')).not.toBeNull());
    const calls = [api.startScan, api.runBatchCall, api.fetchBundle, api.getStats].map(f => vi.mocked(f).mock.calls.length);
    root.querySelector<HTMLButtonElement>('button[data-lang="en"]')!.click();
    expect(root.querySelector('.say2')?.textContent).toContain('1 thing is exposed.');
    expect(root.querySelector('.field.compact button')?.textContent).toBe('Send another');
    expect([api.startScan, api.runBatchCall, api.fetchBundle, api.getStats].map(f => vi.mocked(f).mock.calls.length)).toEqual(calls);
  });

  it('links the logo to the home page on every screen', async () => {
    const root = await mount(fakeApi());
    expect(root.querySelector<HTMLAnchorElement>('.top a.mark')?.getAttribute('href')).toBe('/');
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.sheet')).not.toBeNull());
    expect(root.querySelector<HTMLAnchorElement>('.top a.mark')?.getAttribute('href')).toBe('/');
  });

  it('shows the spent quota on the home screen instead of sending another bot', async () => {
    const api = fakeApi({ startScan: vi.fn(async () => ({ ...startOk(), stats: { ...STATS, used: 300 } })) });
    const root = await mount(api);
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.sheet')).not.toBeNull());
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(root.querySelector('.hang')).not.toBeNull());
    expect(api.startScan).toHaveBeenCalledTimes(1);
  });

  it('sends another bot to the host typed on the report', async () => {
    const api = fakeApi();
    const root = await mount(api);
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.sheet')).not.toBeNull());
    root.querySelector<HTMLInputElement>('.field.compact input')!.value = 'otro.com';
    root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(api.startScan).toHaveBeenLastCalledWith('otro.com', ''));
  });

  it('shows a start error under the form and keeps the form usable', async () => {
    const api = fakeApi({ startScan: vi.fn(async (): Promise<ApiError> => ({ error: 'cooldown', retryAfterS: 90 })) });
    const root = await mount(api);
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.err')?.textContent).toContain('Probá de nuevo en 90 s.'));
    expect(root.querySelector('.err')?.getAttribute('role')).toBe('alert');
    expect(root.querySelector<HTMLInputElement>('input[name="host"]')?.value).toBe('ejemplo.com');
    expect(root.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
    root.querySelector<HTMLButtonElement>('button[data-lang="en"]')!.click();
    expect(root.querySelector('.err')?.textContent).toContain('Try again in 90 s.');
  });

  it('offers the redirect target and fills the input with it', async () => {
    const api = fakeApi({ startScan: vi.fn(async (): Promise<ApiError> => ({ error: 'redirect', to: 'www.ejemplo.com' })) });
    const root = await mount(api);
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.err button')).not.toBeNull());
    expect(root.querySelector('.err')?.textContent).toContain('Ese sitio redirige a www.ejemplo.com.');
    root.querySelector<HTMLButtonElement>('.err button')!.click();
    expect(root.querySelector<HTMLInputElement>('input[name="host"]')?.value).toBe('www.ejemplo.com');
  });

  it('shows the quota countdown', async () => {
    const api = fakeApi({ startScan: vi.fn(async (): Promise<ApiError> => ({ error: 'quota', retryAfterS: 3 * 3600 + 12 * 60 })) });
    const root = await mount(api);
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.err')?.textContent).toBe('Se terminaron los bots de hoy. Vuelven en 3 h 12 min.'));
  });

  it('asks to try again in a few seconds when the service is briefly unavailable', async () => {
    const api = fakeApi({ startScan: vi.fn(async (): Promise<ApiError> => ({ error: 'unavailable', retryAfterS: 3 })) });
    const root = await mount(api);
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.err')?.textContent).toBe('No pude salir justo ahora. Probá de nuevo en unos segundos.'));
    root.querySelector<HTMLButtonElement>('button[data-lang="en"]')!.click();
    expect(root.querySelector('.err')?.textContent).toBe("I couldn't head out just now. Try again in a few seconds.");
    expect(api.startScan).toHaveBeenCalledTimes(1);
  });

  it('says the visit took too long and offers to send another bot', async () => {
    const api = fakeApi({ runBatchCall: vi.fn(async (): Promise<ApiError> => ({ error: 'expired' })) });
    const root = await mount(api);
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.err')?.textContent).toContain('La visita tardó demasiado'));
    expect(root.querySelector('.hang .h b')?.textContent).toBe('Quedan 211 bots por hoy');
    vi.mocked(api.startScan).mockClear();
    root.querySelector<HTMLButtonElement>('.err button')!.click();
    await vi.waitFor(() => expect(api.startScan).toHaveBeenCalledWith('ejemplo.com', ''));
  });

  it('uses the generic message for broken sessions', async () => {
    const api = fakeApi({ runBatchCall: vi.fn(async (): Promise<ApiError> => ({ error: 'ip' })) });
    const root = await mount(api);
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.err')?.textContent).toBe('Algo salió mal en el camino. Mandá otro bot.'));
  });
});
