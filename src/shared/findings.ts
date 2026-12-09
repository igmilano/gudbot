import { AI_CODES } from '../catalog/ai';
import { getCheck } from '../catalog/index';
import type { Check, CheckResult, Lang, ReportState, ServerId, Severity, StackId } from './types';

export interface Entry { result: CheckResult; check: Check }
export type Tr = (key: string, vars?: Record<string, string | number>) => string;

/** A report's results grouped the way every rendering of it shows them. */
export interface Findings {
  security: Entry[];
  exposed: Entry[];
  notes: Entry[];
  unknown: Entry[];
  passed: Entry[];
  ai: Entry[];
  // Replaces "nothing exposed" so a heavily blocked site never reads as a clean one.
  mostlyUnseen: boolean;
  // Every home-page check was blocked: the site's firewall turned the bot away, which no fix in the report addresses.
  siteBlocked: boolean;
}

const SEVERITY_ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
const STACK_NAMES: Record<StackId, string> = {
  laravel: 'Laravel', php: 'PHP', wordpress: 'WordPress', next: 'Next.js', vite: 'Vite', django: 'Django', fastapi: 'FastAPI',
};
export const SERVER_NAMES: Record<ServerId, string | undefined> = { nginx: 'nginx', apache: 'Apache', caddy: 'Caddy', unknown: undefined };

export function severity(entry: Entry): Severity {
  return entry.result.severity ?? entry.check.severity;
}

function bySeverity(a: Entry, b: Entry): number {
  return SEVERITY_ORDER.indexOf(severity(a)) - SEVERITY_ORDER.indexOf(severity(b));
}

export function classify(results: CheckResult[]): Findings {
  const entries = results.flatMap((result): Entry[] => {
    const check = getCheck(result.id);
    return check ? [{ result, check }] : [];
  });
  const security = entries.filter(e => e.check.section === 'security' && e.result.status !== 'info');
  const ai = entries.filter(e => e.check.section === 'ai' && (e.result.status === 'info' || e.result.status === 'unknown'));
  const isFail = (e: Entry) => e.result.status === 'fail';
  const exposed = security.filter(e => isFail(e) && severity(e) !== 'info').sort(bySeverity);
  const notes = security.filter(e => isFail(e) && severity(e) === 'info');
  const unknown = security.filter(e => e.result.status === 'unknown');
  const passed = security.filter(e => e.result.status === 'pass');
  const mostlyUnseen = unknown.length > 0 && unknown.length >= passed.length;
  const home = entries.filter(e => e.check.probe.kind === 'header');
  const siteBlocked = home.length > 0 && home.every(e => e.result.reason === 'blocked');
  return { security, exposed, notes, unknown, passed, ai, mostlyUnseen, siteBlocked };
}

export function withSubject(text: string, entry: Entry): string {
  return entry.result.subject ? `${text} (${entry.result.subject})` : text;
}

/** The headline sentence about improvements, phrased as an addition when there are problems before it. */
export function improvementsLine(findings: Findings, tr: Tr): string {
  const n = findings.notes.length;
  if (n === 0) return '';
  const also = findings.exposed.length > 0;
  if (n === 1) return tr(also ? 'also_improve_one' : 'can_improve_one');
  return tr(also ? 'also_improve' : 'can_improve', { n });
}

/** The sentence that keeps a blocked or mostly unseen report from reading as a clean one, or '' when most of it was seen. */
export function unseenLine(findings: Findings, tr: Tr): string {
  if (findings.siteBlocked) return tr('site_blocked');
  return findings.mostlyUnseen ? tr('saw_little') : '';
}

export function metaLine(state: ReportState, findings: Findings, tr: Tr): string {
  const { security, unknown, passed } = findings;
  const detected = [...state.stacks.map(s => STACK_NAMES[s]), SERVER_NAMES[state.server]].filter(Boolean).join(' + ');
  return [
    detected,
    security.length === 1 ? tr('checks_one') : tr('checks', { n: security.length }),
    unknown.length > 0 ? tr('unverified', { n: unknown.length }) : '',
    passed.length > 0 ? tr('fine', { n: passed.length }) : '',
  ].filter(Boolean).join(' · ');
}

export function reasonText(result: CheckResult, tr: Tr): string {
  if (result.reason === 'timeout') return tr('reason_timeout');
  if (result.reason === 'blocked') return tr('reason_blocked');
  return tr('reason_unclear');
}

export function aiText(entry: Entry, lang: Lang, tr: Tr): string {
  if (entry.result.status === 'unknown') return tr('ai_unknown');
  const code = entry.result.evidence ?? '';
  if (code.startsWith('blocks:')) return tr('ai_blocks', { bots: code.slice('blocks:'.length).split(',').join(', ') });
  return AI_CODES.has(code) ? tr(`ai_${code}`) : entry.check.title[lang];
}
