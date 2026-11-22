import { getCheck } from '../../catalog/index';
import { botSvg } from '../../shared/bot';
import type { Check, CheckResult, Lang, ServerId, Severity, StackId } from '../../shared/types';
import { translate } from '../i18n';

export interface ReportState { host: string; stacks: StackId[]; server: ServerId; bot: number; results: CheckResult[]; skippedBundles: number }

interface Entry { result: CheckResult; check: Check }
type Tr = (key: string, vars?: Record<string, string | number>) => string;

const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
const STACK_NAMES: Record<StackId, string> = {
  laravel: 'Laravel', php: 'PHP', wordpress: 'WordPress', next: 'Next.js', vite: 'Vite', django: 'Django', fastapi: 'FastAPI',
};
const SERVER_NAMES: Record<ServerId, string | undefined> = { nginx: 'nginx', apache: 'Apache', caddy: 'Caddy', unknown: undefined };
const AI_CODES = new Set(['no_robots', 'no_rules', 'allows_all', 'blocked', 'allowed', 'present', 'absent']);
const COPY_FEEDBACK_MS = 1500;

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

// Element.append is typed by the Workers runtime types as HTMLRewriter's, so children go through appendChild.
function add(parent: Node, ...children: (Node | string)[]): void {
  for (const child of children) parent.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
}

function bySeverity(a: Entry, b: Entry): number {
  return SEVERITY_ORDER.indexOf(a.check.severity) - SEVERITY_ORDER.indexOf(b.check.severity);
}

function withSubject(text: string, entry: Entry): string {
  return entry.result.subject ? `${text} (${entry.result.subject})` : text;
}

// `mostlyUnseen` replaces "nothing exposed" so a heavily blocked site never reads as a clean one.
function summary(state: ReportState, exposed: number, mostlyUnseen: boolean, tr: Tr): HTMLElement {
  const heading = node('h2', 'say2');
  heading.tabIndex = -1;
  add(heading, `${tr('back_from', { host: state.host })} `, node('br'));
  if (exposed === 0) {
    add(heading, tr(mostlyUnseen ? 'saw_little' : 'found_none'));
    return heading;
  }
  const full = exposed === 1 ? tr('found_one') : tr('found_many', { n: exposed });
  const em = exposed === 1 ? tr('found_one_em') : tr('found_many_em', { n: exposed });
  add(heading, full.slice(0, full.length - em.length), node('em', '', em));
  if (mostlyUnseen) add(heading, ` ${tr('saw_little')}`);
  return heading;
}

function meta(state: ReportState, total: number, unknown: number, passed: number, tr: Tr): string {
  const detected = [...state.stacks.map(s => STACK_NAMES[s]), SERVER_NAMES[state.server]].filter(Boolean).join(' + ');
  return [
    detected,
    total === 1 ? tr('checks_one') : tr('checks', { n: total }),
    unknown > 0 ? tr('unverified', { n: unknown }) : '',
    passed > 0 ? tr('fine', { n: passed }) : '',
  ].filter(Boolean).join(' · ');
}

function copyButton(text: string, tr: Tr): HTMLButtonElement {
  const button = node('button');
  const label = node('span', '', tr('copy'));
  button.type = 'button';
  add(button, label);
  let reset: ReturnType<typeof setTimeout> | undefined;
  const show = (key: string) => {
    label.textContent = tr(key);
    clearTimeout(reset);
    reset = setTimeout(() => { label.textContent = tr('copy'); }, COPY_FEEDBACK_MS);
  };
  button.addEventListener('click', () => {
    const written = navigator.clipboard?.writeText(text);
    if (!written) return show('copy_failed');
    written.then(() => show('copied'), () => show('copy_failed'));
  });
  return button;
}

function codeBlock(text: string, tr: Tr): HTMLElement {
  const code = node('div', 'code');
  add(code, node('pre', '', text), copyButton(text, tr));
  return code;
}

function fixBlock(entry: Entry, server: ServerId, lang: Lang, tr: Tr): HTMLElement[] {
  const generic = entry.check.fix.generic[lang];
  const snippet = server === 'unknown' ? undefined : entry.check.fix[server];
  if (!snippet) return [codeBlock(generic, tr)];
  return [node('p', '', generic), node('p', 'mono', tr('fix_for', { server: SERVER_NAMES[server]! })), codeBlock(snippet, tr)];
}

function item(entry: Entry, state: ReportState, lang: Lang, tr: Tr, tagged: boolean): HTMLElement {
  const el = node('div', 'item');
  const head = node('div', 't');
  if (tagged) add(head, node('span', entry.check.severity === 'critical' ? 'tag' : 'tag o', tr(`sev_${entry.check.severity}`)));
  add(head, withSubject(entry.check.title[lang], entry));
  add(el, head, node('p', '', entry.check.why[lang]));
  if (entry.result.evidence) add(el, node('p', 'mono', entry.result.evidence));
  add(el, ...fixBlock(entry, state.server, lang, tr));
  return el;
}

function row(left: string, right?: string, first = false): HTMLElement {
  const el = node('div', first ? 'ia first' : 'ia');
  add(el, node('span', '', left));
  if (right !== undefined) add(el, node('span', '', right));
  return el;
}

function fold(label: string, first: boolean, tr: Tr, children: HTMLElement[]): HTMLElement {
  const details = node('details');
  const head = node('summary', first ? 'fold first' : 'fold');
  add(head, node('b', '', label), node('span', '', tr('show')));
  add(details, head, ...children);
  return details;
}

function reasonText(result: CheckResult, tr: Tr): string {
  if (result.reason === 'timeout') return tr('reason_timeout');
  if (result.reason === 'blocked') return tr('reason_blocked');
  return tr('reason_unclear');
}

function aiText(entry: Entry, lang: Lang, tr: Tr): string {
  if (entry.result.status === 'unknown') return tr('ai_unknown');
  const code = entry.result.evidence ?? '';
  if (code.startsWith('blocks:')) return tr('ai_blocks', { bots: code.slice('blocks:'.length).split(',').join(', ') });
  return AI_CODES.has(code) ? tr(`ai_${code}`) : entry.check.title[lang];
}

export function renderReport(el: HTMLElement, state: ReportState, lang: Lang): void {
  const tr: Tr = (key, vars) => translate(lang, key, vars);
  const entries = state.results.flatMap((result): Entry[] => {
    const check = getCheck(result.id);
    return check ? [{ result, check }] : [];
  });
  const security = entries.filter(e => e.check.section === 'security' && e.result.status !== 'info');
  const ai = entries.filter(e => e.check.section === 'ai' && (e.result.status === 'info' || e.result.status === 'unknown'));
  const isFail = (e: Entry) => e.result.status === 'fail';
  const exposed = security.filter(e => isFail(e) && e.check.severity !== 'info').sort(bySeverity);
  const notes = security.filter(e => isFail(e) && e.check.severity === 'info');
  const unknown = security.filter(e => e.result.status === 'unknown');
  const passed = security.filter(e => e.result.status === 'pass');

  const sheet = node('div', 'sheet');
  const who = node('div', 'who');
  const avatar = node('div', 'av');
  avatar.innerHTML = botSvg(state.bot);
  const words = node('div');
  const mostlyUnseen = unknown.length > 0 && unknown.length >= passed.length;
  add(words, summary(state, exposed.length, mostlyUnseen, tr), node('div', 'mono', meta(state, security.length, unknown.length, passed.length, tr)));
  add(who, avatar, words);
  add(sheet, who);

  if (security.length > 0) {
    const strip = node('div', 'strip');
    strip.setAttribute('aria-hidden', 'true');
    const segment = (className: string) => (e: Entry) => {
      const i = node('i', className);
      i.title = e.check.name[lang];
      return i;
    };
    add(strip, ...exposed.map(segment('x')), ...unknown.map(segment('q')), ...[...passed, ...notes].map(segment('')));
    add(sheet, strip);
  }

  for (const e of exposed) add(sheet, item(e, state, lang, tr, true));

  const folds: [string, HTMLElement[]][] = [];
  if (unknown.length > 0) folds.push([tr('unverified', { n: unknown.length }), unknown.map(e => row(withSubject(e.check.name[lang], e), reasonText(e.result, tr)))]);
  if (passed.length > 0) folds.push([tr('fine', { n: passed.length }), passed.map(e => row(withSubject(e.check.name[lang], e)))]);
  if (notes.length > 0) folds.push([tr('worth_a_look', { n: notes.length }), notes.map(e => item(e, state, lang, tr, false))]);
  folds.forEach(([label, children], i) => add(sheet, fold(label, i === 0, tr, children)));

  if (ai.length > 0) {
    const heading = node('div', 'sec', tr('ai_title'));
    add(heading, node('span', '', tr('ai_note')));
    add(sheet, heading, ...ai.map((e, i) => row(e.check.name[lang], aiText(e, lang, tr), i === 0)));
  }

  if (state.skippedBundles > 0) {
    add(sheet, node('p', 'mono', state.skippedBundles === 1 ? tr('skipped_one') : tr('skipped', { n: state.skippedBundles })));
  }

  const bye = node('div', 'bye');
  const byeBot = node('i');
  byeBot.innerHTML = botSvg(state.bot, { ink: true });
  add(bye, byeBot, node('span', '', tr('notice_long')));
  add(sheet, bye);

  el.replaceChildren(sheet);
}
