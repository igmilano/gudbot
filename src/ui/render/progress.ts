import { getCheck } from '../../catalog/index';
import { botSvg } from '../../shared/bot';
import { t } from '../i18n';
import { setPixelText } from './digits';

export function batchPath(plan: string[][], index: number): string | undefined {
  const id = plan[index]?.[0];
  const probe = id === undefined ? undefined : getCheck(id)?.probe;
  if (probe?.kind === 'http') return `GET ${probe.path}`;
  if (probe?.kind === 'dns') return `DNS ${probe.record}`;
  return undefined;
}

export function renderProgress(el: HTMLElement, host: string, done: number, total: number, bot: number, path?: string): void {
  // The live region is created once so screen readers announce each update instead of a new node.
  if (!el.querySelector('.trk')) {
    el.innerHTML = '<div class="trk" aria-hidden="true"></div><div class="now" tabindex="-1" aria-live="polite"></div><div class="mono path"></div>';
  }
  const stops = Math.max(total, 1);
  const at = Math.min(done, stops - 1);
  let track = '';
  for (let i = 0; i < stops; i++) {
    if (i < at) track += '<i class="done"></i>';
    else if (i === at) track += `<i class="at"><u>${botSvg(bot)}</u></i>`;
    else track += '<i></i>';
  }
  el.querySelector('.trk')!.innerHTML = track;
  setPixelText(el.querySelector('.now')!, total === 0
    ? t('progress_leaving', { host })
    : t('progress_batch', { n: at + 1, total, host }));
  const line = el.querySelector<HTMLElement>('.path')!;
  line.textContent = path ?? '';
  line.hidden = !path;
}
