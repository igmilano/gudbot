import { USER_AGENT_MARK } from '../shared/config';
import { aiText, classify, improvementsLine, metaLine, reasonText, SERVER_NAMES, severity, unseenLine, withSubject, type Entry, type Tr } from '../shared/findings';
import { translate } from '../shared/i18n';
import type { Lang, ServerId, StoredReport } from '../shared/types';

function item(entry: Entry, server: ServerId, lang: Lang, tr: Tr, heading: string): string[] {
  const { check } = entry;
  const evidence = entry.result.evidence ? [entry.result.evidence, ''] : [];
  const lines = [`${heading} ${withSubject(check.title[lang], entry)}`, '', check.why[lang], '', ...evidence, check.fix.generic[lang], ''];
  const snippet = server === 'unknown' ? undefined : check.fix[server];
  if (snippet) lines.push(`${tr('fix_for', { server: SERVER_NAMES[server]! })}:`, '', '```', snippet, '```', '');
  return lines;
}

/** The plain-text twin of the report page, for clients that do not run JavaScript. */
export function reportMarkdown(report: StoredReport, lang: Lang): string {
  const tr: Tr = (key, vars) => translate(lang, key, vars);
  const findings = classify(report.results);
  const { exposed, notes, unknown, passed, ai } = findings;
  const count = exposed.length === 1 ? tr('found_one') : tr('found_many', { n: exposed.length });
  const unseen = unseenLine(findings, tr);
  const found = (exposed.length === 0
    ? [unseen || tr('found_none'), improvementsLine(findings, tr)]
    : [count, improvementsLine(findings, tr), unseen]).filter(Boolean).join(' ');
  const date = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(report.createdAt));

  const lines = [
    `# GudBot · ${report.host}`, '',
    `${tr('back_from', { host: report.host })} ${found}`, '',
    metaLine(report, findings, tr), '',
    tr('shared_saved', { date: `${date} UTC` }), '',
  ];
  if (findings.siteBlocked) {
    const steps = [tr('let_in_rule', { ua: `\`${USER_AGENT_MARK}\`` }), tr('let_in_send'), tr('let_in_remove')];
    lines.push(`## ${tr('let_in')}`, '', ...steps.map((step, i) => `${i + 1}. ${step}`), '');
  }
  for (const e of exposed) lines.push(...item(e, report.server, lang, tr, `## [${tr(`sev_${severity(e)}`)}]`));
  if (notes.length > 0) {
    lines.push(`## ${tr('improvements')}`, '');
    for (const e of notes) lines.push(...item(e, report.server, lang, tr, '###'));
  }
  if (unknown.length > 0) {
    lines.push(`## ${tr('unverified', { n: unknown.length })}`, '', ...unknown.map(e => `- ${withSubject(e.check.name[lang], e)}: ${reasonText(e.result, tr)}`), '');
  }
  if (passed.length > 0) lines.push(`## ${tr('fine', { n: passed.length })}`, '', ...passed.map(e => `- ${withSubject(e.check.name[lang], e)}`), '');
  if (ai.length > 0) lines.push(`## ${tr('ai_title')} (${tr('ai_note')})`, '', ...ai.map(e => `- ${e.check.name[lang]}: ${aiText(e, lang, tr)}`), '');
  if (report.skippedBundles > 0) lines.push(report.skippedBundles === 1 ? tr('skipped_one') : tr('skipped', { n: report.skippedBundles }), '');
  lines.push(`> ${tr('notice_long')}`, '');
  return lines.join('\n');
}
