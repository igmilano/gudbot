// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planBatches } from '../../src/catalog/index';
import type { CheckResult, StartOk, Stats, StoredReport } from '../../src/shared/types';
import type { Api, ReportApi } from '../../src/ui/api';
import { setLang } from '../../src/ui/i18n';
import { mountApp } from '../../src/ui/main';

const STATS: Stats = { day: '2026-11-21', used: 88, total: 4830, limit: 300, resetsAt: '2026-11-22T00:00:00Z' };
const PLAN = planBatches([]);
const ID = 'AbCdEfGhIjKlMnOpQrStUv';

function startOk(): StartOk {
  return {
    token: 'tok', host: 'ejemplo.com', page: 'https://ejemplo.com/', stacks: [], server: 'nginx', batches: PLAN.length, bot: 88,
    headerResults: [], bundles: [], skippedBundles: 0, stats: { ...STATS, used: 89, total: 4831 },
  };
}

function fakeApi(): Api {
  return {
    getStats: vi.fn(async () => STATS),
    startScan: vi.fn(async () => startOk()),
    runBatchCall: vi.fn(async (_t: string, index: number) => ({
      results: PLAN[index].map((id): CheckResult => (id === 'env-file' ? { id, status: 'fail', evidence: 'APP_KEY=****' } : { id, status: 'pass' })),
    })),
    fetchBundle: vi.fn(async () => ({ text: '<html></html>', hasMap: false })),
    probeBackends: vi.fn(async () => ({ results: [] })),
  };
}

const STORED: StoredReport = {
  host: 'ejemplo.com', stacks: [], server: 'nginx', bot: 88, skippedBundles: 0, createdAt: '2026-11-21T12:00:00.000Z',
  results: [{ id: 'env-file', status: 'fail' }, { id: 'git-head', status: 'pass' }],
};

function fakeReports(overrides: Partial<ReportApi> = {}): ReportApi {
  return {
    shareReport: vi.fn(async () => ({ id: ID })),
    getReport: vi.fn(async () => STORED),
    ...overrides,
  };
}

function stubClipboard(writeText: (text: string) => Promise<void> = async () => {}) {
  const fn = vi.fn(writeText);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: fn }, configurable: true });
  return fn;
}

async function mount(reports: ReportApi, api = fakeApi()) {
  const root = document.createElement('div');
  document.body.appendChild(root);
  await mountApp(root, api, reports);
  return root;
}

async function scanned(reports: ReportApi) {
  const root = await mount(reports);
  root.querySelector<HTMLInputElement>('input[name="host"]')!.value = 'ejemplo.com';
  const consent = root.querySelector<HTMLInputElement>('input[name="consent"]')!;
  consent.checked = true;
  consent.dispatchEvent(new Event('change'));
  root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await vi.waitFor(() => expect(root.querySelector('.sheet')).not.toBeNull());
  return root;
}

const shareButton = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('.aside button')!;
const status = (root: HTMLElement) => root.querySelector<HTMLElement>('.aside [role="status"]')!;

beforeEach(() => {
  setLang('es');
  history.replaceState(null, '', '/');
});
afterEach(() => {
  document.body.innerHTML = '';
  document.head.querySelectorAll('meta[name="robots"]').forEach(m => m.remove());
  history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

describe('sharing a finished report', () => {
  it('stores the report on the first click and copies its link', async () => {
    const writeText = stubClipboard();
    const reports = fakeReports();
    const root = await scanned(reports);
    expect(shareButton(root).textContent).toBe('Copiar enlace para compartir');
    expect(root.querySelector('.aside')?.textContent).toContain('El enlace dura 30 días.');
    expect(reports.shareReport).not.toHaveBeenCalled();

    shareButton(root).click();
    await vi.waitFor(() => expect(status(root).textContent).toBe('Enlace copiado'));
    const url = `${location.origin}/r/${ID}`;
    expect(writeText).toHaveBeenCalledWith(url);
    expect(status(root).getAttribute('aria-live')).toBe('polite');
    const field = root.querySelector<HTMLInputElement>('.aside input')!;
    expect(field.hidden).toBe(false);
    expect(field.readOnly).toBe(true);
    expect(field.value).toBe(url);

    const [token, results, skipped] = vi.mocked(reports.shareReport).mock.calls[0];
    expect(token).toBe('tok');
    expect(skipped).toBe(0);
    expect(results).toContainEqual({ id: 'env-file', status: 'fail' });
    expect(results.every(r => r.evidence === undefined)).toBe(true);
  });

  it('reuses the link on later clicks without storing again', async () => {
    const writeText = stubClipboard();
    const reports = fakeReports();
    const root = await scanned(reports);
    shareButton(root).click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    shareButton(root).click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    expect(reports.shareReport).toHaveBeenCalledTimes(1);
  });

  it('falls back to the selectable field when the clipboard fails', async () => {
    stubClipboard(async () => { throw new Error('denied'); });
    const root = await scanned(fakeReports());
    shareButton(root).click();
    await vi.waitFor(() => expect(status(root).textContent).toBe('No pude copiarlo. Seleccioná el enlace y copialo a mano.'));
    const field = root.querySelector<HTMLInputElement>('.aside input')!;
    expect(field.hidden).toBe(false);
    expect(document.activeElement).toBe(field);
  });

  it('says when the scan is too old to share', async () => {
    stubClipboard();
    const root = await scanned(fakeReports({ shareReport: vi.fn(async () => ({ error: 'expired' })) }));
    shareButton(root).click();
    await vi.waitFor(() => expect(status(root).textContent).toBe('Este reporte ya es muy viejo para compartirlo. Mandá otro bot.'));
    expect(root.querySelector<HTMLInputElement>('.aside input')!.hidden).toBe(true);
  });

  it('translates the share texts with the language switch', async () => {
    stubClipboard();
    const root = await scanned(fakeReports());
    shareButton(root).click();
    await vi.waitFor(() => expect(status(root).textContent).toBe('Enlace copiado'));
    root.querySelector<HTMLButtonElement>('button[data-lang="en"]')!.click();
    expect(shareButton(root).textContent).toBe('Copy share link');
    expect(status(root).textContent).toBe('Link copied');
  });
});

describe('opening a shared link', () => {
  it('shows the stored report with its date, a fresh-check form and noindex', async () => {
    history.replaceState(null, '', `/r/${ID}`);
    const reports = fakeReports();
    const api = fakeApi();
    const root = await mount(reports, api);
    expect(reports.getReport).toHaveBeenCalledWith(ID);
    expect(root.classList.contains('bx')).toBe(true);
    expect(root.querySelector('.say2')?.textContent).toContain('Hay 1 cosa a la vista.');
    expect(root.querySelector('.saved')?.textContent).toContain('2026');
    expect(root.querySelector('.saved')?.textContent).toContain('mandá otro bot');
    expect(root.querySelector('.aside button')).toBeNull();
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex');
    expect(api.getStats).not.toHaveBeenCalled();

    root.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(() => expect(root.querySelector('input[name="consent"]')).not.toBeNull());
    expect(location.pathname).toBe('/');
    expect(root.querySelector<HTMLInputElement>('input[name="host"]')?.value).toBe('ejemplo.com');
  });

  it('falls back to the home screen with a message for an unknown id', async () => {
    history.replaceState(null, '', `/r/${ID}`);
    const reports = fakeReports({ getReport: vi.fn(async () => ({ error: 'not_found' })) });
    const root = await mount(reports);
    expect(location.pathname).toBe('/');
    expect(root.querySelector('.err')?.textContent).toBe('Ese reporte no existe o ya venció (los enlaces duran 30 días). Podés mandar un bot nuevo.');
  });

  it('does not ask the server about a malformed id', async () => {
    history.replaceState(null, '', '/r/not-an-id');
    const reports = fakeReports();
    const root = await mount(reports);
    expect(reports.getReport).not.toHaveBeenCalled();
    expect(root.querySelector('.err')?.textContent).toContain('Ese reporte no existe');
  });
});
