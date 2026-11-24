import type { Lang } from '../shared/types';
import { DAILY_LIMIT } from '../shared/config';
import { translate } from '../shared/i18n';

export { STRINGS } from '../shared/i18n';

const STORAGE_KEY = 'lang';
let current: Lang = 'en';

function isLang(value: unknown): value is Lang {
  return value === 'es' || value === 'en';
}

export function detectLang(): Lang {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLang(stored)) return stored;
  } catch {
    // Storage can be blocked (private mode, disabled site data); the browser language still applies.
  }
  return navigator.language?.toLowerCase().startsWith('es') ? 'es' : 'en';
}

export function setLang(l: Lang, { remember = false }: { remember?: boolean } = {}): void {
  current = l;
  document.documentElement.lang = l;
  if (!remember) return;
  try {
    localStorage.setItem(STORAGE_KEY, l);
  } catch {
    // Same as above: the choice just is not remembered.
  }
}

export function getLang(): Lang {
  return current;
}

export function t(key: string, vars?: Record<string, string | number>): string {
  return translate(current, key, vars);
}

// es-AR groups four-digit numbers (4.830); plain 'es' leaves them as 4830.
const NUMBER_LOCALE: Record<Lang, string> = { es: 'es-AR', en: 'en-US' };

export function formatNumber(n: number, lang: Lang): string {
  return new Intl.NumberFormat(NUMBER_LOCALE[lang]).format(n);
}

export function formatReset(resetsAt: string, lang: Lang, timeZone?: string, limit: number = DAILY_LIMIT): string {
  const parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(new Date(resetsAt));
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const zone = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'UTC';
  const key = hour === '01' ? 'reset_one' : 'reset';
  return translate(lang, key, { limit: formatNumber(limit, lang), time: `${hour}:${minute}`, zone });
}

export function formatCountdown(ms: number, lang: Lang): string {
  const minutes = Math.max(0, Math.ceil(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const time = h > 0 ? (m > 0 ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
  return translate(lang, 'countdown', { time });
}
