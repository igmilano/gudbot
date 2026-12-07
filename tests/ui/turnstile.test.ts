// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planBatches } from '../../src/catalog/index';
import type { StartOk, Stats } from '../../src/shared/types';
import type { Api, ApiError } from '../../src/ui/api';
import { setLang } from '../../src/ui/i18n';
import { loadTurnstile, mountApp } from '../../src/ui/main';

type RenderOptions = {
  appearance?: string;
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'before-interactive-callback'?: () => void;
};

const STATS: Stats = { day: '2026-11-21', used: 88, total: 4830, limit: 300, resetsAt: '2026-11-22T00:00:00Z' };

function fakeTurnstile() {
  const widgets: { box: HTMLElement; options: RenderOptions }[] = [];
  const turnstile = {
    render: vi.fn((box: HTMLElement, options: RenderOptions) => {
      widgets.push({ box, options });
      return `w${widgets.length}`;
    }),
    remove: vi.fn(),
  };
  return { turnstile, widgets, solve: (token: string) => widgets.at(-1)!.options.callback!(token) };
}

function fakeApi(): Api {
  return {
    getStats: vi.fn(async () => STATS),
    startScan: vi.fn(async (): Promise<ApiError> => ({ error: 'cooldown', retryAfterS: 30 })),
    runBatchCall: vi.fn(),
    fetchBundle: vi.fn(),
    probeBackends: vi.fn(),
    checkVersions: vi.fn(),
  };
}

function scanningApi(): Api {
  const plan = planBatches([], 'ejemplo.com');
  const started: StartOk = {
    token: 'scan', host: 'ejemplo.com', page: 'https://ejemplo.com/', stacks: [], server: 'nginx', batches: plan.length, bot: 88,
    headerResults: [], bundles: [], skippedBundles: 0, stats: { ...STATS, used: 89, total: 4831 },
  };
  return {
    getStats: vi.fn(async () => STATS),
    startScan: vi.fn(async () => started),
    runBatchCall: vi.fn(async (_t: string, index: number) => ({ results: plan[index].map(id => ({ id, status: 'pass' as const })) })),
    fetchBundle: vi.fn(async () => ({ text: '<html></html>', hasMap: false })),
    probeBackends: vi.fn(async () => ({ results: [] })),
    checkVersions: vi.fn(async () => ({ results: [] })),
  };
}

let script: HTMLScriptElement;

async function mount(api: Api) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  await mountApp(root, api);
  const host = root.querySelector<HTMLInputElement>('input[name="host"]')!;
  host.value = 'ejemplo.com';
  host.dispatchEvent(new Event('input'));
  return root;
}

const send = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
const submit = (root: HTMLElement) => root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));

beforeEach(() => {
  setLang('es');
  loadTurnstile(s => { script = s; });
});

afterEach(() => {
  document.body.innerHTML = '';
  delete window.turnstile;
});

describe('Turnstile', () => {
  it('renders a widget on the home screen and holds a click until the token arrives', async () => {
    const fake = fakeTurnstile();
    window.turnstile = fake.turnstile;
    script.onload!(new Event('load'));
    const api = fakeApi();
    const root = await mount(api);
    expect(fake.turnstile.render).toHaveBeenCalledTimes(1);
    expect(fake.widgets[0].box).toBe(root.querySelector('.ts'));
    expect(send(root).disabled).toBe(false);
    submit(root);
    expect(api.startScan).not.toHaveBeenCalled();
    expect(send(root).getAttribute('aria-busy')).toBe('true');
    fake.solve('tok-1');
    expect(api.startScan).toHaveBeenCalledWith('ejemplo.com', 'tok-1');
  });

  it('keeps the widget out of the layout until Turnstile asks the visitor to interact', async () => {
    const fake = fakeTurnstile();
    window.turnstile = fake.turnstile;
    script.onload!(new Event('load'));
    const root = await mount(fakeApi());
    const box = root.querySelector('.ts')!;
    expect(fake.widgets[0].options.appearance).toBe('interaction-only');
    expect(box.classList.contains('on')).toBe(false);
    fake.widgets[0].options['before-interactive-callback']!();
    expect(box.classList.contains('on')).toBe(true);
  });

  it('spends the token on submit and needs a fresh widget and token for the next one', async () => {
    const fake = fakeTurnstile();
    window.turnstile = fake.turnstile;
    script.onload!(new Event('load'));
    const api = fakeApi();
    const root = await mount(api);
    fake.solve('tok-1');
    submit(root);
    expect(api.startScan).toHaveBeenCalledWith('ejemplo.com', 'tok-1');
    expect(fake.turnstile.remove).toHaveBeenCalledWith('w1');

    await vi.waitFor(() => expect(root.querySelector('.err')?.textContent).toContain('Probá de nuevo en 30 s.'));
    await vi.waitFor(() => expect(fake.turnstile.render).toHaveBeenCalledTimes(2));
    expect(fake.widgets[1].box).toBe(root.querySelector('.ts'));
    submit(root);
    expect(api.startScan).toHaveBeenCalledTimes(1);

    fake.solve('tok-2');
    expect(api.startScan).toHaveBeenLastCalledWith('ejemplo.com', 'tok-2');
  });

  it('sends another bot from the report without stopping at the home screen', async () => {
    const fake = fakeTurnstile();
    window.turnstile = fake.turnstile;
    script.onload!(new Event('load'));
    const api = scanningApi();
    const root = await mount(api);
    fake.solve('tok-1');
    submit(root);
    await vi.waitFor(() => expect(root.querySelector('.sheet')).not.toBeNull());
    expect(fake.widgets.at(-1)!.box).toBe(root.querySelector('.ts'));

    root.querySelector<HTMLInputElement>('.field.compact input')!.value = 'otro.com';
    submit(root);
    expect(api.startScan).toHaveBeenCalledTimes(1);
    expect(send(root).getAttribute('aria-busy')).toBe('true');
    fake.solve('tok-2');
    expect(root.querySelector('.say')).toBeNull();
    expect(api.startScan).toHaveBeenLastCalledWith('otro.com', 'tok-2');
  });

  it('explains when the verification script cannot load and keeps the button disabled', async () => {
    const root = await mount(fakeApi());
    script.onerror!(new Event('error'));
    expect(root.querySelector('.ts')?.textContent)
      .toBe('No se pudo cargar la verificación anti-bots. Desactivá el bloqueador para este sitio y recargá.');
    expect(send(root).disabled).toBe(true);
    root.querySelector<HTMLButtonElement>('button[data-lang="en"]')!.click();
    expect(root.querySelector('.ts')?.textContent).toBe("The anti-bot check couldn't load. Turn off your blocker for this site and reload.");
  });
});
