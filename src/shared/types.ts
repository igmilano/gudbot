export type Lang = 'es' | 'en';
export type L10n = Record<Lang, string>;
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type StackId = 'laravel' | 'php' | 'wordpress' | 'next' | 'vite' | 'django' | 'fastapi';
export type ServerId = 'nginx' | 'apache' | 'caddy' | 'unknown';
export type Probe =
  | { kind: 'http'; path: string; query?: string; scheme?: 'http'; headers?: Record<string, string>; userAgent?: string }
  | { kind: 'header'; htmlOnly?: boolean }  // htmlOnly: skipped when the home is not an HTML page
  | { kind: 'dns'; record: 'SPF' | 'DMARC' | 'CAA' }
  | { kind: 'bundle' }
  | { kind: 'backend'; provider: 'supabase' | 'firebase' }
  | { kind: 'version'; package: 'next' };
export interface HeaderMatch { name: string; regex?: string; meta?: boolean }  // meta: a <meta http-equiv> in the page counts too
export interface Match {
  failWhen: 'match' | 'no-match';
  status?: number[];                       // defaults to [200]
  bodyRegex?: string;
  notHtml?: boolean;
  header?: HeaderMatch | HeaderMatch[];    // all must hold
  anyHeader?: HeaderMatch[];               // at least one must hold
  noEvidence?: boolean;                    // for matches whose line cannot be masked, such as binary files
  evidenceGroup?: boolean;                 // bodyRegex's first capture group is the evidence, unmasked: it must hold no secret
}
export type HostTrait = 'platform-subdomain' | 'hsts-preloaded';
export interface Check {
  id: string; name: L10n; section: 'security' | 'ai'; stacks: StackId[] | ['*']; severity: Severity;
  skipOn?: HostTrait[];                    // hosts where the owner cannot act on the finding
  probe: Probe; match?: Match; title: L10n; why: L10n;
  fix: { generic: L10n; nginx?: string; apache?: string; caddy?: string };
}
export type Status = 'fail' | 'pass' | 'unknown' | 'info';
export interface CheckResult {
  id: string; status: Status; subject?: string; evidence?: string; reason?: 'timeout' | 'blocked' | 'ambiguous';
  severity?: Severity;                     // version checks only: the worst advisory found, over the check's default
}
export interface Baseline { status: number; hash: string }
export interface ReportState { host: string; stacks: StackId[]; server: ServerId; bot: number; results: CheckResult[]; skippedBundles: number }
export interface StoredReport extends ReportState { createdAt: string }
export interface Stats { day: string; used: number; total: number; limit: number; resetsAt: string }
export interface Env { KV: KVNamespace; TURNSTILE_SECRET: string; TOKEN_SECRET: string; DAILY_HEAD_START?: string; USAGE?: AnalyticsEngineDataset }
export interface StartOk { token: string; host: string; page: string; stacks: StackId[]; server: ServerId; batches: number; bot: number;
  headerResults: CheckResult[]; bundles: string[]; skippedBundles: number; stats: Stats }
export interface Backends {
  supabase?: { url: string; key: string; tables: string[] };
  firebase?: { projectId: string; apiKey: string; databaseURL?: string; storageBucket?: string; collections: string[] };
}
