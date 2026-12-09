import { USER_AGENT_MARK } from './config';
import { SERVER_NAMES, withSubject, type Entry, type Findings } from './findings';
import { translate } from './i18n';
import type { Lang, ServerId } from './types';

function block(entry: Entry, n: number, server: ServerId, lang: Lang): string[] {
  const { check } = entry;
  const evidence = check.match?.evidenceGroup || check.probe.kind === 'version' ? entry.result.evidence : undefined;
  const lines = [`${n}. ${withSubject(check.title[lang], entry)}`, check.why[lang], ...(evidence ? [evidence] : []), check.fix.generic[lang]];
  const snippet = server === 'unknown' ? undefined : check.fix[server];
  if (snippet) lines.push(`${translate(lang, 'fix_for', { server: SERVER_NAMES[server]! })}:`, '```', snippet, '```');
  return [...lines, ''];
}

/** Every fix in a report as one prompt for a coding agent. Only evidence from evidenceGroup matches and version checks goes in, since other evidence can hold secrets. */
export function agentPrompt(host: string, server: ServerId, findings: Pick<Findings, 'exposed' | 'notes' | 'siteBlocked'>, lang: Lang): string {
  const lines = [translate(lang, 'agent_intro', { host }), ''];
  findings.exposed.forEach((e, i) => lines.push(...block(e, i + 1, server, lang)));
  if (findings.notes.length > 0) {
    lines.push(`${translate(lang, 'improvements')}:`, '');
    findings.notes.forEach((e, i) => lines.push(...block(e, i + 1, server, lang)));
  }
  if (findings.siteBlocked) lines.push(translate(lang, 'agent_blocked', { ua: USER_AGENT_MARK }));
  return lines.join('\n').trimEnd();
}
