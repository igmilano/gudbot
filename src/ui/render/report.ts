import { botSvg } from '../../shared/bot';
import { USER_AGENT_MARK } from '../../shared/config';
import { aiText, classify, improvementsLine, metaLine, reasonText, SERVER_NAMES, severity, unseenLine, withSubject, type Entry, type Findings, type Tr } from '../../shared/findings';
import { translate } from '../../shared/i18n';
import { agentPrompt } from '../../shared/prompt';
import type { Lang, ReportState, ServerId } from '../../shared/types';
import { pixelText } from './digits';

export type { ReportState };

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

function summary(state: ReportState, findings: Findings, tr: Tr): HTMLElement {
  const exposed = findings.exposed.length;
  const improvements = improvementsLine(findings, tr);
  const unseen = unseenLine(findings, tr);
  const heading = node('h1', 'say2');
  heading.tabIndex = -1;
  add(heading, `${tr('back_from', { host: state.host })} `, node('br'));
  if (exposed === 0) {
    add(heading, ...pixelText([unseen || tr('found_none'), improvements].filter(Boolean).join(' ')));
    return heading;
  }
  const full = exposed === 1 ? tr('found_one') : tr('found_many', { n: exposed });
  const em = exposed === 1 ? tr('found_one_em') : tr('found_many_em', { n: exposed });
  const emphasis = node('em');
  add(emphasis, ...pixelText(em));
  add(heading, ...pixelText(full.slice(0, full.length - em.length)), emphasis);
  if (improvements) add(heading, ...pixelText(` ${improvements}`));
  if (unseen) add(heading, ` ${unseen}`);
  return heading;
}

function letIn(tr: Tr): HTMLElement {
  const el = node('div', 'item let');
  const rule = node('li');
  const [before, after] = tr('let_in_rule').split('{ua}');
  add(rule, before, node('code', '', USER_AGENT_MARK), after);
  const steps = node('ol');
  add(steps, rule, node('li', '', tr('let_in_send')), node('li', '', tr('let_in_remove')));
  add(el, node('div', 't', tr('let_in')), steps);
  return el;
}

function copyButton(text: string, tr: Tr, labelKey = 'copy'): HTMLButtonElement {
  const button = node('button');
  const label = node('span', '', tr(labelKey));
  button.type = 'button';
  add(button, label);
  let reset: ReturnType<typeof setTimeout> | undefined;
  const show = (key: string) => {
    label.textContent = tr(key);
    clearTimeout(reset);
    reset = setTimeout(() => { label.textContent = tr(labelKey); }, COPY_FEEDBACK_MS);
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
  if (tagged) add(head, node('span', severity(entry) === 'critical' ? 'tag' : 'tag o', tr(`sev_${severity(entry)}`)));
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

export function renderReport(el: HTMLElement, state: ReportState, lang: Lang): void {
  const tr: Tr = (key, vars) => translate(lang, key, vars);
  const findings = classify(state.results);
  const { security, exposed, notes, unknown, passed, ai } = findings;

  const sheet = node('div', 'sheet');
  const who = node('div', 'who');
  const avatar = node('div', 'av');
  avatar.innerHTML = botSvg(state.bot);
  const words = node('div');
  add(words, summary(state, findings, tr), node('div', 'mono', metaLine(state, findings, tr)));
  if (exposed.length + notes.length > 0) {
    const all = copyButton(agentPrompt(state.host, state.server, findings, lang), tr, 'copy_all');
    all.className = 'all';
    add(words, all);
  }
  add(who, avatar, words);
  add(sheet, who);
  if (findings.siteBlocked) add(sheet, letIn(tr));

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
  if (notes.length > 0) add(sheet, node('div', 'sec', tr('improvements')), ...notes.map(e => item(e, state, lang, tr, false)));

  const folds: [string, HTMLElement[]][] = [];
  if (unknown.length > 0) folds.push([tr('unverified', { n: unknown.length }), unknown.map(e => row(withSubject(e.check.name[lang], e), reasonText(e.result, tr)))]);
  if (passed.length > 0) folds.push([tr('fine', { n: passed.length }), passed.map(e => row(withSubject(e.check.name[lang], e)))]);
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
