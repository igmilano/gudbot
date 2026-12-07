import type { Stats } from '../../shared/types';
import { DAILY_LIMIT } from '../../shared/config';
import { botSvg, rng } from '../../shared/bot';
import { setPixelText } from './digits';
import { formatCountdown, formatNumber, formatReset, getLang, t } from '../i18n';

const HOP_SHARE = 0.22;
const HOP_PERIOD_S = 3;

function slots(limit: number, used: number, highlightNext: boolean): string {
  const hop = rng(4);
  let html = '';
  for (let i = 0; i < limit; i++) {
    if (i < used) html += '<i class="gone"></i>';
    else if (i === used && highlightNext) html += `<i class="me">${botSvg(i, { ink: true })}</i>`;
    else if (hop() < HOP_SHARE) html += `<i class="hop" style="animation-delay:${(hop() * HOP_PERIOD_S).toFixed(2)}s">${botSvg(i)}</i>`;
    else html += `<i>${botSvg(i)}</i>`;
  }
  return html;
}

function idleSlots(count: number): string {
  let html = '';
  for (let i = 0; i < count; i++) html += `<i class="idle">${botSvg(i)}</i>`;
  return html;
}

export function renderHangar(el: HTMLElement, stats: Stats | null): void {
  const lang = getLang();
  el.innerHTML = '<div class="h"><b></b><span class="mono"></span></div><div class="bots" role="img"></div><div class="f"><span></span></div>';
  const heading = el.querySelector('.h b')!;
  const total = el.querySelector('.h .mono')!;
  const grid = el.querySelector('.bots')!;
  const footer = el.querySelector<HTMLElement>('.f')!;

  if (!stats) {
    heading.textContent = t('stats_unavailable');
    grid.setAttribute('aria-label', t('stats_unavailable'));
    grid.innerHTML = idleSlots(DAILY_LIMIT);
    footer.hidden = true;
    return;
  }

  const used = Math.min(Math.max(stats.used, 0), stats.limit);
  const left = stats.limit - used;
  const status = left === 0
    ? formatCountdown(Date.parse(stats.resetsAt) - Date.now(), lang)
    : left === 1 ? t('left_one') : t('left', { n: formatNumber(left, lang) });

  setPixelText(heading, status);
  total.textContent = stats.total === 1 ? t('total_one') : t('total', { n: formatNumber(stats.total, lang) });
  grid.setAttribute('aria-label', status);
  grid.innerHTML = slots(stats.limit, used, left > 0);
  footer.firstElementChild!.textContent = formatReset(stats.resetsAt, lang, undefined, stats.limit);
}
