import { MAX_BACKEND_NAMES } from '../shared/config';
import { BACKEND_NAME, jwtRole } from '../shared/keys';
import type { Backends } from '../shared/types';
import { VERSION } from '../shared/versions';

// user:password@host, skipping template placeholders such as ${user} and a database on the developer's own machine.
const DATABASE_URL = new RegExp(
  '(?<![A-Za-z0-9+.-])(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\\+srv)?|rediss?|amqps?)://'
  + '[^\\s:/@"\'`${}<>]{1,64}:[^\\s/@"\'`${}<>]{1,128}@(?!(?:localhost|127\\.0\\.0\\.1)(?![A-Za-z0-9.-]))[A-Za-z0-9-]{1,63}',
);

// Every pattern runs over up to 512 KB of hostile text, so each one starts at a fixed literal behind a token
// boundary and uses only bounded quantifiers over classes that cannot overlap what follows them.
const SECRET_PATTERNS: { id: string; find: (text: string) => string | undefined }[] = [
  { id: 'secret-aws', find: first(/(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![0-9A-Z])/) },
  { id: 'secret-stripe-live', find: first(/(?<![A-Za-z0-9_])sk_live_[0-9A-Za-z]{20,247}/) },
  { id: 'secret-llm-key', find: first(/(?<![A-Za-z0-9_-])sk-(?:ant|proj|svcacct|admin)-[A-Za-z0-9_-]{20,300}/) },
  { id: 'secret-google-oauth', find: first(/(?<![A-Za-z0-9_-])GOCSPX-[A-Za-z0-9_-]{20,64}/) },
  { id: 'secret-private-key', find: first(/-----BEGIN (?:[A-Z]{1,20} )?PRIVATE KEY(?: BLOCK)?-----/) },
  { id: 'secret-supabase-service', find: first(/(?<![A-Za-z0-9_-])sb_secret_[A-Za-z0-9_-]{10,200}/) },
  { id: 'secret-supabase-service', find: text => jwtWithRole(text, 'service_role') },
  { id: 'secret-database-url', find: first(DATABASE_URL) },
  { id: 'secret-github', find: first(/(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82})(?![A-Za-z0-9_])/) },
  { id: 'secret-slack', find: first(/(?<![A-Za-z0-9_-])xox[abposr]-[0-9A-Za-z-]{10,250}/) },
  { id: 'secret-sendgrid', find: first(/(?<![A-Za-z0-9_-])SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/) },
  { id: 'secret-webhook', find: first(/https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]{6,12}\/B[A-Z0-9]{6,12}\/[A-Za-z0-9]{20,32}/) },
  { id: 'secret-webhook', find: first(/https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/[0-9]{17,20}\/[A-Za-z0-9_-]{60,72}/) },
];

// Next.js sets this global in its client runtime, in both the app and the pages router.
const NEXT_VERSION = /window\.next\s?=\s?\{version:\s?"([0-9][0-9A-Za-z.-]{4,80})"/;
const NEXT_DATA_KEY = /"([A-Za-z0-9_]{1,100})":"[^"]/g;
const SECRET_KEY_SUFFIXES = ['SECRET', 'PASSWORD', 'PRIVATE_KEY'];

const SUPABASE_URL = /https:\/\/[a-z0-9]{20}\.supabase\.co(?![A-Za-z0-9.-])/;
const SUPABASE_PUBLISHABLE = /(?<![A-Za-z0-9_-])sb_publishable_[A-Za-z0-9_-]{10,200}/;
// Array.from, Buffer.from, typed arrays and supabase.storage.from take values or buckets, not table names.
const SUPABASE_TABLE = /(?<!(?:Array|Buffer|Object|Iterator|storage))\.from\(\s?(['"`])([^'"`\n]{1,64})\1\s?\)/g;
const FIREBASE_PROJECT_ID = /projectId["']?\s?:\s?["']([a-z0-9-]{1,63})["']/;
const FIREBASE_API_KEY = /apiKey["']?\s?:\s?["'](AIza[0-9A-Za-z_-]{35})["']/;
const FIREBASE_DATABASE_URL =
  /databaseURL["']?\s?:\s?["'](https:\/\/[a-z0-9-]{1,63}\.(?:firebaseio\.com|[a-z0-9-]{1,63}\.firebasedatabase\.app))\/?["']/;
const FIREBASE_BUCKET = /storageBucket["']?\s?:\s?["']([a-z0-9-]{1,63}\.(?:appspot\.com|firebasestorage\.app))["']/;
const FIRESTORE_COLLECTION = /(?<![A-Za-z0-9_$])collection\(\s?(?:[A-Za-z_$][A-Za-z0-9_$]{0,40}\s?,\s?)?(['"`])([^'"`\n]{1,64})\1/g;
const JWT = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,1000}\.eyJ[A-Za-z0-9_-]{5,4000}\.[A-Za-z0-9_-]{5,1000}/g;
// Decoding is the costly step, so a text packed with JWT-shaped strings is only sampled.
const MAX_JWT_CANDIDATES = 200;

function first(regex: RegExp): (text: string) => string | undefined {
  return text => regex.exec(text)?.[0];
}

function jwtWithRole(text: string, role: string): string | undefined {
  let examined = 0;
  for (const [jwt] of text.matchAll(JWT)) {
    if (jwtRole(jwt) === role) return jwt;
    if (++examined >= MAX_JWT_CANDIDATES) break;
  }
  return undefined;
}

function mask(match: string): string {
  return `${match.slice(0, 6)}••••`;
}

function nextDataSecretKey(text: string): string | undefined {
  const tag = text.indexOf('id="__NEXT_DATA__"');
  if (tag < 0) return undefined;
  const start = text.indexOf('>', tag) + 1;
  if (start === 0) return undefined;
  const end = text.indexOf('</script', start);
  const json = text.slice(start, end < 0 ? text.length : end);
  for (const [, key] of json.matchAll(NEXT_DATA_KEY)) {
    if (SECRET_KEY_SUFFIXES.some(suffix => key.endsWith(suffix))) return key;
  }
  return undefined;
}

export function findSecrets(text: string): { id: string; evidence: string }[] {
  const found = new Map<string, string>();
  for (const { id, find } of SECRET_PATTERNS) {
    if (found.has(id)) continue;
    const match = find(text);
    if (match) found.set(id, mask(match));
  }
  const nextKey = nextDataSecretKey(text);
  if (nextKey) found.set('next-data-env', mask(nextKey));
  return [...found].map(([id, evidence]) => ({ id, evidence }));
}

function names(text: string, regex: RegExp): string[] {
  const unique = new Set<string>();
  for (const match of text.matchAll(regex)) {
    if (unique.size >= MAX_BACKEND_NAMES) break;
    if (BACKEND_NAME.test(match[2])) unique.add(match[2]);
  }
  return [...unique];
}

function supabaseKey(text: string): string | undefined {
  return jwtWithRole(text, 'anon') ?? SUPABASE_PUBLISHABLE.exec(text)?.[0];
}

export function findBackends(text: string): Backends {
  const backends: Backends = {};

  const url = SUPABASE_URL.exec(text)?.[0];
  const key = url && supabaseKey(text);
  if (url && key) backends.supabase = { url, key, tables: names(text, SUPABASE_TABLE) };

  const projectId = FIREBASE_PROJECT_ID.exec(text)?.[1];
  const apiKey = FIREBASE_API_KEY.exec(text)?.[1];
  if (projectId && apiKey) {
    const databaseURL = FIREBASE_DATABASE_URL.exec(text)?.[1];
    const storageBucket = FIREBASE_BUCKET.exec(text)?.[1];
    backends.firebase = {
      projectId,
      apiKey,
      ...(databaseURL && { databaseURL }),
      ...(storageBucket && { storageBucket }),
      collections: names(text, FIRESTORE_COLLECTION),
    };
  }
  return backends;
}

export function findNextVersion(text: string): string | undefined {
  const version = NEXT_VERSION.exec(text)?.[1];
  return version !== undefined && VERSION.test(version) ? version : undefined;
}
