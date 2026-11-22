import type { L10n, Lang } from '../shared/types';
import { DAILY_LIMIT } from '../shared/config';

export const STRINGS: Record<string, L10n> = {
  headline: {
    es: 'Mandá un bot bueno antes de que lleguen los malos.',
    en: 'Send a good bot before the bad ones show up.',
  },
  headline_em: { es: 'los malos.', en: 'the bad ones show up.' },
  sub: {
    es: 'Revisa tu sitio como lo haría uno que busca archivos, claves y paneles abiertos. Te dice qué encontró y cómo cerrarlo.',
    en: 'It looks at your site the way a bad bot would: open files, leaked keys, exposed panels. Then it tells you what it found and how to close it.',
  },
  placeholder: { es: 'tusitio.com', en: 'yoursite.com' },
  host_label: { es: 'Dominio a revisar', en: 'Domain to check' },
  send: { es: 'Mandar bot', en: 'Send bot' },
  consent: { es: 'Es mi sitio o tengo permiso para revisarlo', en: "It's my site or I have permission to check it" },
  notice_short: { es: 'Revisión básica. No reemplaza una auditoría.', en: "Basic check. It doesn't replace an audit." },
  lang_switch: { es: 'Idioma', en: 'Language' },
  left: { es: 'Quedan {n} bots por hoy', en: '{n} bots left today' },
  left_one: { es: 'Queda 1 bot por hoy', en: '1 bot left today' },
  total: { es: '{n} sitios revisados', en: '{n} sites checked' },
  total_one: { es: '1 sitio revisado', en: '1 site checked' },
  reset: { es: 'Hay {limit} bots por día. Se renuevan a las {time} ({zone}).', en: 'There are {limit} bots per day. They reset at {time} ({zone}).' },
  reset_one: { es: 'Hay {limit} bots por día. Se renuevan a la {time} ({zone}).', en: 'There are {limit} bots per day. They reset at {time} ({zone}).' },
  countdown: { es: 'Vuelven en {time}', en: "They're back in {time}" },
  stats_unavailable: { es: 'Contador no disponible por ahora', en: 'Counter unavailable right now' },

  progress_leaving: { es: 'Saliendo hacia {host}', en: 'Heading to {host}' },
  progress_batch: { es: 'Tanda {n} de {total} en {host}', en: 'Batch {n} of {total} on {host}' },

  send_another: { es: 'Mandar otro', en: 'Send another' },
  back_from: { es: 'Volví de {host}.', en: "I'm back from {host}." },
  found_many: { es: 'Hay {n} cosas a la vista.', en: '{n} things are exposed.' },
  found_many_em: { es: '{n} cosas a la vista.', en: '{n} things are exposed.' },
  found_one: { es: 'Hay 1 cosa a la vista.', en: '1 thing is exposed.' },
  found_one_em: { es: '1 cosa a la vista.', en: '1 thing is exposed.' },
  found_none: { es: 'No encontré nada a la vista.', en: 'I found nothing exposed.' },
  saw_little: { es: 'No pude ver la mayor parte del sitio.', en: "I couldn't see most of the site." },
  checks: { es: '{n} revisiones', en: '{n} checks' },
  checks_one: { es: '1 revisión', en: '1 check' },
  unverified: { es: '{n} sin verificar', en: '{n} unverified' },
  fine: { es: '{n} bien', en: '{n} fine' },
  worth_a_look: { es: '{n} para tener en cuenta', en: '{n} worth a look' },
  show: { es: 'ver ▾', en: 'show ▾' },
  sev_critical: { es: 'CRÍTICO', en: 'CRITICAL' },
  sev_high: { es: 'ALTO', en: 'HIGH' },
  sev_medium: { es: 'MEDIO', en: 'MEDIUM' },
  sev_low: { es: 'BAJO', en: 'LOW' },
  fix_for: { es: 'Arreglo para {server}', en: 'Fix for {server}' },
  copy: { es: 'Copiar', en: 'Copy' },
  copied: { es: 'Copiado', en: 'Copied' },
  copy_failed: { es: 'No se pudo copiar', en: "Couldn't copy" },
  reason_timeout: { es: 'tardó demasiado', en: 'took too long' },
  reason_blocked: { es: 'bloqueado', en: 'blocked' },
  reason_unclear: { es: 'no se pudo saber', en: 'could not tell' },
  ai_title: { es: 'Y con los bots de IA', en: 'And with AI bots' },
  ai_note: { es: 'informativo, no cuenta arriba', en: 'informative, not counted above' },
  ai_unknown: { es: 'no se pudo comprobar', en: 'could not check' },
  ai_no_robots: { es: 'no existe', en: 'missing' },
  ai_no_rules: { es: 'no les dice nada', en: 'says nothing to them' },
  ai_blocks: { es: 'bloquea a {bots}', en: 'blocks {bots}' },
  ai_allows_all: { es: 'los nombra sin bloquearlos', en: 'names them without blocking' },
  ai_blocked: { es: 'el servidor lo rechaza', en: 'the server turns it away' },
  ai_allowed: { es: 'entra sin bloqueo', en: 'gets in unblocked' },
  ai_present: { es: 'existe', en: 'present' },
  ai_absent: { es: 'no existe', en: 'missing' },
  skipped: { es: 'No revisé {n} scripts de terceros o extra.', en: "I didn't check {n} third-party or extra scripts." },
  skipped_one: { es: 'No revisé 1 script de terceros o extra.', en: "I didn't check 1 third-party or extra script." },
  notice_long: {
    es: 'Soy un bot simple: solo veo lo que se ve desde afuera. Que yo no encuentre nada no significa que tu sitio sea seguro. Si manejás pagos o datos de usuarios, sumá una auditoría de verdad.',
    en: "I'm a simple bot: I only see what's visible from outside. Me finding nothing doesn't mean your site is secure. If you handle payments or user data, get a real audit.",
  },

  err_invalid_host: { es: 'Ese dominio no parece válido. Probá con algo como tusitio.com.', en: "That domain doesn't look valid. Try something like yoursite.com." },
  err_consent: { es: 'Marcá la casilla de permiso para mandar el bot.', en: 'Tick the permission box to send the bot.' },
  err_captcha: { es: 'No pude confirmar que sos una persona. Esperá la verificación y probá de nuevo.', en: "I couldn't confirm you're a person. Wait for the check and try again." },
  err_private_host: { es: 'Ese dominio apunta a una red privada. Solo reviso sitios públicos.', en: 'That domain points to a private network. I only check public sites.' },
  err_unreachable: { es: 'No pude llegar a ese sitio. Revisá que esté en línea.', en: "I couldn't reach that site. Check that it's online." },
  err_rate_ip: { es: 'Mandaste muchos bots en esta hora. Probá de nuevo en {n} min.', en: "You've sent a lot of bots this hour. Try again in {n} min." },
  err_rate_ip_plain: { es: 'Mandaste muchos bots en esta hora. Probá de nuevo más tarde.', en: "You've sent a lot of bots this hour. Try again later." },
  err_cooldown: { es: 'Ese sitio se revisó hace muy poco. Probá de nuevo en {n} s.', en: 'That site was just checked. Try again in {n} s.' },
  err_cooldown_plain: { es: 'Ese sitio se revisó hace muy poco. Probá de nuevo en un rato.', en: 'That site was just checked. Try again in a bit.' },
  err_quota: { es: 'Se terminaron los bots de hoy. {countdown}.', en: "Today's bots are used up. {countdown}." },
  err_quota_plain: { es: 'Se terminaron los bots de hoy.', en: "Today's bots are used up." },
  err_redirect: { es: 'Ese sitio redirige a {to}. ¿Revisamos ese?', en: 'That site redirects to {to}. Check that one instead?' },
  err_redirect_use: { es: 'Usar {to}', en: 'Use {to}' },
  err_session: { es: 'Algo salió mal en el camino. Mandá otro bot.', en: 'Something went wrong on the way. Send another bot.' },
  err_expired: { es: 'La visita tardó demasiado y se cortó.', en: 'The visit took too long and was cut short.' },
  err_expired_retry: { es: 'Mandar otro bot', en: 'Send another bot' },
  err_unavailable: { es: 'No pude salir justo ahora. Probá de nuevo en unos segundos.', en: "I couldn't head out just now. Try again in a few seconds." },
  err_network: { es: 'No hay conexión. Revisá tu internet y probá de nuevo.', en: 'No connection. Check your internet and try again.' },
  err_turnstile_blocked: { es: 'No se pudo cargar la verificación anti-bots. Desactivá el bloqueador para este sitio y recargá.', en: "The anti-bot check couldn't load. Turn off your blocker for this site and reload." },
  err_default: { es: 'Algo falló de nuestro lado. Probá de nuevo en un rato.', en: 'Something failed on our side. Try again in a bit.' },

  share: { es: 'Copiar enlace para compartir', en: 'Copy share link' },
  share_lasts: { es: 'El enlace dura {n} días.', en: 'The link lasts {n} days.' },
  share_label: { es: 'Enlace al reporte', en: 'Link to the report' },
  share_copied: { es: 'Enlace copiado', en: 'Link copied' },
  share_copy_manual: { es: 'No pude copiarlo. Seleccioná el enlace y copialo a mano.', en: "I couldn't copy it. Select the link and copy it yourself." },
  share_expired: { es: 'Este reporte ya es muy viejo para compartirlo. Mandá otro bot.', en: 'This report is too old to share. Send another bot.' },
  share_failed: { es: 'No pude guardar el reporte. Probá de nuevo en un rato.', en: "I couldn't save the report. Try again in a bit." },
  shared_saved: {
    es: 'Reporte guardado de una revisión del {date}. Puede estar desactualizado: mandá otro bot para ver cómo está hoy.',
    en: 'Saved report from a check on {date}. It may be out of date: send another bot to see how things look today.',
  },
  err_report_not_found: {
    es: 'Ese reporte no existe o ya venció (los enlaces duran {n} días). Podés mandar un bot nuevo.',
    en: "That report doesn't exist or has expired (links last {n} days). You can send a new bot.",
  },
};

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

export function translate(lang: Lang, key: string, vars: Record<string, string | number> = {}): string {
  const text = STRINGS[key]?.[lang] ?? key;
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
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
