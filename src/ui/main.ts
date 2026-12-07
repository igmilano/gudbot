import './styles.css';
import { planBatches } from '../catalog/index';
import { REPORT_TTL_S } from '../shared/config';
import { REPORT_ID } from '../shared/keys';
import { shareableResults } from '../shared/report';
import type { Lang, Stats, StoredReport } from '../shared/types';
import { botSvg, letterOBotSvg } from '../shared/bot';
import { api, reportApi, type Api, type ApiError, type ReportApi } from './api';
import { detectLang, formatCountdown, getLang, setLang, t } from './i18n';
import { renderHangar } from './render/hangar';
import { batchPath, renderProgress } from './render/progress';
import { renderReport, type ReportState } from './render/report';
import { mountShare } from './render/share';
import { runScan } from './scan';

declare global {
  interface Window {
    turnstile?: {
      render(el: HTMLElement, opts: {
        sitekey: string;
        theme?: 'light' | 'dark' | 'auto';
        appearance?: 'always' | 'execute' | 'interaction-only';
        callback?: (token: string) => void;
        'expired-callback'?: () => void;
        'error-callback'?: () => void;
        'before-interactive-callback'?: () => void;
      }): string | undefined;
      remove(widgetId: string): void;
    };
  }
}

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const TURNSTILE_TEST_SITEKEY = '1x00000000000000000000AA';

type SubmitHandler = (host: string, turnstile: string) => void;
let submitHandler: SubmitHandler | undefined;
let reports: ReportApi = reportApi;
let refetchTimer: ReturnType<typeof setTimeout> | undefined;

let turnstileRequired = false;
let turnstileWidget: string | undefined;
let turnstileTarget: { box: HTMLElement; onChange: () => void } | undefined;
let turnstileToken = '';
let turnstileFailed = false;
// The slot the hangar highlights is the bot that leaves on the next scan.
let nextBot = 0;

const REFETCH_MARGIN_MS = 5_000;

export function onSubmit(handler: SubmitHandler): void {
  submitHandler = handler;
}

const TOP = `<header class="top"><a class="mark" href="/" aria-label="gudbot"><span aria-hidden="true">gudb</span>${letterOBotSvg()}<span aria-hidden="true">t</span></a><span class="mono lang" role="group"><button type="button" data-lang="es">ES</button> <button type="button" data-lang="en">EN</button></span></header>`;

const HOME = `
<div class="in">
  ${TOP}
  <h1 class="say"><span class="lead"></span><em data-t="headline_em"></em></h1>
  <div class="sub" data-t="sub"></div>
  <form class="field" novalidate>
    <input class="v" name="host" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false">
    <button class="go" type="submit" disabled><i></i><span data-t="send"></span></button>
  </form>
  <div class="under"><span data-t="notice_short"></span></div>
  <div class="err" role="alert" hidden></div>
  <div class="ts"></div>
  <section class="hang"></section>
</div>`;

const PROGRESS = `<div class="in">${TOP}<section class="run"></section></div>`;

const REPORT = `
<div class="in">
  ${TOP}
  <form class="field compact" novalidate>
    <input class="v" name="host" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false">
    <button class="go" type="submit"><span></span></button>
  </form>
  <div class="ts"></div>
  <div class="aside"></div>
  <div class="report"></div>
</div>`;

function wireLang(root: HTMLElement, onChange: () => void): () => void {
  const group = root.querySelector<HTMLElement>('.lang')!;
  const buttons = root.querySelectorAll<HTMLButtonElement>('button[data-lang]');
  const sync = () => {
    group.setAttribute('aria-label', t('lang_switch'));
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.lang === getLang()));
  };
  for (const button of buttons) {
    button.addEventListener('click', () => {
      setLang(button.dataset.lang as Lang, { remember: true });
      onChange();
    });
  }
  return sync;
}

function releaseTurnstile(): void {
  if (turnstileWidget !== undefined) window.turnstile?.remove(turnstileWidget);
  turnstileWidget = undefined;
  turnstileToken = '';
}

function showTurnstileFailure(): void {
  const box = turnstileTarget?.box;
  if (!box?.isConnected) return;
  const message = document.createElement('p');
  message.className = 'err';
  message.setAttribute('role', 'alert');
  message.textContent = t('err_turnstile_blocked');
  box.replaceChildren(message);
}

// Tokens are single-use, so every home screen gets a fresh widget.
function renderTurnstile(): void {
  if (turnstileFailed) {
    showTurnstileFailure();
    turnstileTarget?.onChange();
    return;
  }
  const target = turnstileTarget;
  if (!window.turnstile || !target?.box.isConnected) return;
  releaseTurnstile();
  const setToken = (token: string) => {
    turnstileToken = token;
    target.onChange();
  };
  turnstileWidget = window.turnstile.render(target.box, {
    sitekey: import.meta.env.VITE_TURNSTILE_SITEKEY || TURNSTILE_TEST_SITEKEY,
    theme: 'light',
    appearance: 'interaction-only',
    callback: token => setToken(token),
    'expired-callback': () => setToken(''),
    'error-callback': () => setToken(''),
    // The widget's markup is the same whether hidden or shown, so the box only takes space once it asks for a click.
    'before-interactive-callback': () => target.box.classList.add('on'),
  });
}

// A click before the Turnstile token arrives is kept and sent as soon as it does.
function armSend(box: HTMLElement, send: HTMLButtonElement, updateSend: () => void, go: (token: string) => void): () => void {
  let waiting = false;
  const setWaiting = (on: boolean) => {
    waiting = on;
    send.classList.toggle('busy', on);
    send.setAttribute('aria-busy', String(on));
  };
  const launch = () => {
    setWaiting(false);
    const token = turnstileToken;
    releaseTurnstile();
    updateSend();
    go(token);
  };
  turnstileTarget = {
    box,
    onChange: () => {
      updateSend();
      if (waiting && turnstileToken && !send.disabled) launch();
    },
  };
  renderTurnstile();
  return () => {
    if (send.disabled) return;
    if (turnstileRequired && !turnstileToken) return setWaiting(true);
    launch();
  };
}

function errorText(error: ApiError): string {
  const wait = error.retryAfterS;
  switch (error.error) {
    case 'invalid_host':
    case 'captcha':
    case 'private_host':
    case 'unreachable':
    case 'network':
    case 'expired':
    case 'unavailable':
      return t(`err_${error.error}`);
    case 'rate_ip':
      return wait ? t('err_rate_ip', { n: Math.ceil(wait / 60) }) : t('err_rate_ip_plain');
    case 'cooldown':
      return wait ? t('err_cooldown', { n: wait }) : t('err_cooldown_plain');
    case 'quota':
      return wait ? t('err_quota', { countdown: formatCountdown(wait * 1000, getLang()) }) : t('err_quota_plain');
    case 'redirect':
      return error.to ? t('err_redirect', { to: error.to }) : t('err_default');
    case 'replay':
    case 'token':
    case 'ip':
      return t('err_session');
    case 'not_found':
      return t('err_report_not_found', { n: Math.round(REPORT_TTL_S / 86400) });
    default:
      return t('err_default');
  }
}

export interface HomeOptions { host?: string; error?: ApiError; stats?: Stats; submit?: boolean }

export async function mountHome(root: HTMLElement, client: Pick<Api, 'getStats'>, options: HomeOptions = {}): Promise<void> {
  clearTimeout(refetchTimer);
  root.classList.add('bx');
  root.innerHTML = HOME;
  const form = root.querySelector('form')!;
  const host = root.querySelector<HTMLInputElement>('input[name="host"]')!;
  const send = root.querySelector<HTMLButtonElement>('.go')!;
  const sendBot = send.querySelector('i')!;
  const hangar = root.querySelector<HTMLElement>('.hang')!;
  const errorBox = root.querySelector<HTMLElement>('.err')!;
  host.value = options.host ?? '';

  let stats: Stats | null = null;
  let statsSettled = false;
  let errorAction: HTMLButtonElement | undefined;

  const updateSend = () => {
    const exhausted = stats !== null && stats.used >= stats.limit;
    send.disabled = exhausted || host.value.trim() === '' || turnstileFailed;
    if (errorAction && options.error?.error === 'expired') errorAction.disabled = send.disabled;
  };

  const renderError = () => {
    const { error } = options;
    errorBox.hidden = !error;
    errorAction = undefined;
    if (!error) return;
    errorBox.replaceChildren(document.createElement('p'));
    errorBox.firstElementChild!.textContent = errorText(error);
    if (error.error === 'redirect' && error.to) {
      const to = error.to;
      errorAction = document.createElement('button');
      errorAction.textContent = t('err_redirect_use', { to });
      errorAction.addEventListener('click', () => {
        host.value = to;
        updateSend();
        host.focus();
      });
    } else if (error.error === 'expired') {
      errorAction = document.createElement('button');
      errorAction.textContent = t('err_expired_retry');
      errorAction.addEventListener('click', () => form.requestSubmit());
    }
    if (errorAction) {
      errorAction.type = 'button';
      errorBox.appendChild(errorAction);
      updateSend();
    }
  };

  const syncLang = wireLang(root, () => applyTexts());
  const applyTexts = () => {
    for (const node of root.querySelectorAll<HTMLElement>('[data-t]')) node.textContent = t(node.dataset.t!);
    root.querySelector('.lead')!.textContent = t('headline').slice(0, -t('headline_em').length);
    host.placeholder = t('placeholder');
    host.setAttribute('aria-label', t('host_label'));
    syncLang();
    renderError();
    if (turnstileFailed) showTurnstileFailure();
    if (statsSettled) renderHangar(hangar, stats);
  };

  host.addEventListener('input', updateSend);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submitSend();
  });

  const showStats = (next: Stats | null) => {
    stats = next;
    statsSettled = true;
    nextBot = stats?.used ?? 0;
    sendBot.innerHTML = botSvg(stats?.used ?? 0, { ink: true });
    renderHangar(hangar, stats);
    updateSend();
    if (stats && stats.used >= stats.limit) {
      refetchTimer = setTimeout(loadStats, Math.max(0, Date.parse(stats.resetsAt) - Date.now()) + REFETCH_MARGIN_MS);
    }
  };

  const loadStats = async () => {
    clearTimeout(refetchTimer);
    let next: Stats | null;
    try {
      next = await client.getStats();
    } catch {
      next = null;
    }
    showStats(next);
  };

  sendBot.innerHTML = botSvg(options.stats?.used ?? 0, { ink: true });
  applyTexts();
  const submitSend = armSend(root.querySelector<HTMLElement>('.ts')!, send, updateSend, token => submitHandler?.(host.value.trim(), token));
  if (options.stats) showStats(options.stats);
  else await loadStats();
  if (options.submit) form.requestSubmit();
}

// A report comes either from a scan in this tab, which can still be shared, or from a shared link.
type ReportSource = { token: string } | { createdAt: string };

function showReport(root: HTMLElement, client: Api, state: ReportState, source: ReportSource, stats?: Stats): void {
  clearTimeout(refetchTimer);
  root.classList.add('bx');
  root.innerHTML = REPORT;
  const form = root.querySelector('form')!;
  const host = root.querySelector<HTMLInputElement>('input[name="host"]')!;
  const send = root.querySelector<HTMLButtonElement>('.go')!;
  const button = send.querySelector('span')!;
  const aside = root.querySelector<HTMLElement>('.aside')!;
  const sheet = root.querySelector<HTMLElement>('.report')!;
  host.value = state.host;

  let syncAside: () => void;
  if ('token' in source) {
    syncAside = mountShare(aside, async () => {
      const shared = await reports.shareReport(source.token, shareableResults(state.results), state.skippedBundles);
      return 'error' in shared ? shared : `${location.origin}/r/${shared.id}`;
    });
  } else {
    const note = document.createElement('p');
    note.className = 'saved';
    aside.replaceChildren(note);
    syncAside = () => {
      const date = new Intl.DateTimeFormat(getLang(), { dateStyle: 'long', timeStyle: 'short' }).format(new Date(source.createdAt));
      note.textContent = t('shared_saved', { date });
    };
  }

  const syncLang = wireLang(root, () => draw());
  const draw = () => {
    syncLang();
    host.setAttribute('aria-label', t('host_label'));
    button.textContent = t('send_another');
    syncAside();
    renderReport(sheet, state, getLang());
  };
  // The home screen explains an empty field, a spent quota and a missing verification script.
  const submitSend = armSend(root.querySelector<HTMLElement>('.ts')!, send, () => {}, (token) => {
    if (sharedReportId()) history.replaceState(null, '', '/');
    submitHandler?.(host.value.trim(), token);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const exhausted = stats !== undefined && stats.used >= stats.limit;
    if (host.value.trim() !== '' && !exhausted && !turnstileFailed) return submitSend();
    if (sharedReportId()) history.replaceState(null, '', '/');
    void mountHome(root, client, { host: host.value.trim(), stats, submit: true });
    root.querySelector<HTMLInputElement>('input[name="host"]')?.focus();
  });

  draw();
  root.querySelector<HTMLElement>('.say2')?.focus();
}

async function visit(root: HTMLElement, client: Api, requested: string, turnstile: string, bot: number): Promise<void> {
  clearTimeout(refetchTimer);
  root.innerHTML = PROGRESS;
  const run = root.querySelector<HTMLElement>('.run')!;
  const progress = { host: requested, done: 0, total: 0, bot, path: undefined as string | undefined };
  const syncLang = wireLang(root, () => draw());
  const draw = () => {
    syncLang();
    renderProgress(run, progress.host, progress.done, progress.total, progress.bot, progress.path);
  };
  draw();
  run.querySelector<HTMLElement>('.now')?.focus();

  let plan: string[][] = [];
  let stats: Stats | undefined;
  let token = '';
  let state: ReportState | undefined;
  const backHome = (error: ApiError) => void mountHome(root, client, { host: requested, error, stats });

  try {
    await runScan(requested, turnstile, client, (event) => {
      switch (event.type) {
        case 'started':
          plan = planBatches(event.stacks, event.host);
          stats = event.stats;
          token = event.token;
          state = { host: event.host, stacks: event.stacks, server: event.server, bot: event.bot, results: [...event.headerResults], skippedBundles: 0 };
          Object.assign(progress, { host: event.host, total: event.batches + 1, bot: event.bot, path: batchPath(plan, 0) });
          draw();
          break;
        case 'batch':
          state?.results.push(...event.results);
          Object.assign(progress, { done: event.index + 1, path: batchPath(plan, event.index + 1) });
          draw();
          break;
        case 'results':
          state?.results.push(...event.results);
          break;
        case 'done':
          if (state && stats) showReport(root, client, { ...state, skippedBundles: event.skippedBundles }, { token }, stats);
          break;
        case 'error':
          backHome(event);
          break;
        case 'expired':
          backHome({ error: 'expired' });
          break;
      }
    });
  } catch {
    backHome({ error: 'unexpected' });
  }
}

function sharedReportId(): string | undefined {
  return /^\/r\/([^/]+)\/?$/.exec(location.pathname)?.[1];
}

async function openShared(root: HTMLElement, client: Api, id: string): Promise<void> {
  const robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'noindex';
  document.head.appendChild(robots);
  const report: StoredReport | ApiError = REPORT_ID.test(id) ? await reports.getReport(id) : { error: 'not_found' };
  if ('error' in report) {
    history.replaceState(null, '', '/');
    return mountHome(root, client, { error: report });
  }
  const { createdAt, ...state } = report;
  showReport(root, client, state, { createdAt });
}

export function mountApp(root: HTMLElement, client: Api, reportClient: ReportApi = reportApi): Promise<void> {
  reports = reportClient;
  onSubmit((host, turnstile) => void visit(root, client, host, turnstile, nextBot));
  const id = sharedReportId();
  return id ? openShared(root, client, id) : mountHome(root, client);
}

export function loadTurnstile(appendScript: (script: HTMLScriptElement) => void = s => document.head.appendChild(s)): void {
  turnstileRequired = true;
  const script = document.createElement('script');
  script.src = TURNSTILE_SRC;
  script.async = true;
  script.onload = renderTurnstile;
  script.onerror = () => {
    turnstileFailed = true;
    renderTurnstile();
  };
  appendScript(script);
}

const app = document.getElementById('app');
if (app) {
  setLang(detectLang());
  loadTurnstile();
  void mountApp(app, api);
}
