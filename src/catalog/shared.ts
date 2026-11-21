import type { Check, L10n, Match, Probe, Severity } from '../shared/types';

// Bodies are matched with the `m` flag, where `^` is any line start; this lookbehind pins a match to byte 0.
export const AT_START = '(?<![\\s\\S])';

type HttpProbe = Extract<Probe, { kind: 'http' }>;

// A bare path means a plain GET.
export function httpCheck(id: string, name: L10n, stacks: Check['stacks'], severity: Severity, probe: string | HttpProbe, match: Match,
  title: L10n, why: L10n, fix: Check['fix']): Check {
  return {
    id, name, section: 'security', stacks, severity,
    probe: typeof probe === 'string' ? { kind: 'http', path: probe } : probe,
    match, title, why, fix,
  };
}
