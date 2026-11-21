export const AI_BOTS = ['GPTBot', 'ClaudeBot', 'CCBot', 'Google-Extended', 'PerplexityBot', 'Bytespider'] as const;

// Lengths of the longest Allow and Disallow rules that match the root path; 0 means none.
interface Rules { allow: number; disallow: number; hasRules: boolean }

const WILDCARD = '*';
const TRACKED = new Set<string>([WILDCARD, ...AI_BOTS.map(bot => bot.toLowerCase())]);

function matchesRoot(value: string): boolean {
  if (value[0] !== '/') return false;
  for (let i = 1; i < value.length; i++) if (value[i] !== '*') return false;
  return true;
}

export function parseRobotsAi(text: string, truncated = false): { blocked: string[]; mentioned: string[] } {
  // Groups naming the same agent are merged, as RFC 9309 asks.
  const rules = new Map<string, Rules>();
  let group: Rules[] = [];
  let inRules = false;

  const readLine = (line: string) => {
    const hash = line.indexOf('#');
    if (hash !== -1) line = line.slice(0, hash);
    const colon = line.indexOf(':');
    if (colon === -1) return;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (field === 'user-agent') {
      if (inRules) { group = []; inRules = false; }
      const agent = value.toLowerCase();
      if (!TRACKED.has(agent)) return;
      let entry = rules.get(agent);
      if (!entry) { entry = { allow: 0, disallow: 0, hasRules: false }; rules.set(agent, entry); }
      group.push(entry);
    } else if (field === 'disallow' || field === 'allow') {
      inRules = true;
      const length = matchesRoot(value) ? value.length : 0;
      for (const entry of group) {
        entry.hasRules = true;
        if (field === 'disallow') entry.disallow = Math.max(entry.disallow, length);
        else entry.allow = Math.max(entry.allow, length);
      }
    }
  };

  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char !== '\n' && char !== '\r') continue;
    readLine(text.slice(start, i));
    start = i + 1;
  }
  // A cut body may end mid-line, and its last group may have lost its rules.
  if (!truncated) readLine(text.slice(start));
  else for (const [agent, entry] of rules) if (!entry.hasRules) rules.delete(agent);

  // The longest matching rule wins and Allow wins a tie, as in RFC 9309.
  const blocks = (entry: Rules | undefined) => entry !== undefined && entry.disallow > entry.allow;
  const mentioned = AI_BOTS.filter(bot => rules.has(bot.toLowerCase()));
  const blocked = AI_BOTS.filter(bot => blocks(rules.get(bot.toLowerCase()) ?? rules.get(WILDCARD)));
  return { blocked, mentioned };
}
