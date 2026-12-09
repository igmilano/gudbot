export const BATCH_SIZE = 10;
export const BODY_LIMIT = 4096;
export const PROBE_TIMEOUT_MS = 5000;
export const TOKEN_TTL_S = 120;
// Each window counts the scans an IP sent within its last windowS seconds; the longest window is how long they're kept.
export const IP_LIMITS = [
  { windowS: 600, max: 6 },
  { windowS: 1800, max: 12 },
  { windowS: 3600, max: 20 },
] as const;
export const COOLDOWN_S = 120;
export const DAILY_LIMIT = 300;
export const BUNDLE_LIMIT = 524288;
export const MAX_BUNDLES = 3;
export const MAX_BACKEND_NAMES = 15;
// Site owners allowlist the bot by this prefix, so it must not change between versions.
export const USER_AGENT_MARK = 'gudbot/';
export const USER_AGENT = `${USER_AGENT_MARK}1.0 (+https://nxo-gudbot.pages.dev)`;
export const HOME_LIMIT = 65536;
export const MAX_PATH_LENGTH = 512;
export const REPORT_TTL_S = 30 * 86400;
// How long after its scan token expires a report can still be shared.
export const SHARE_WINDOW_S = 3600;
