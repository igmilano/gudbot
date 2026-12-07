import { describe, expect, it } from 'vitest';
import { getCheck } from '../../src/catalog';
import { secretsChecks } from '../../src/catalog/secrets';
import { MAX_BACKEND_NAMES } from '../../src/shared/config';
import { findBackends, findNextVersion, findSecrets } from '../../src/ui/secrets';

function b64url(text: string): string {
  return Buffer.from(text).toString('base64url');
}

function jwt(payload: Record<string, unknown>): string {
  return `${b64url('{"alg":"HS256","typ":"JWT"}')}.${b64url(JSON.stringify(payload))}.${'s'.repeat(43)}`;
}

const SERVICE_JWT = jwt({ iss: 'supabase', ref: 'abcdefghijklmnopqrst', role: 'service_role', iat: 1700000000 });
const ANON_JWT = jwt({ iss: 'supabase', ref: 'abcdefghijklmnopqrst', role: 'anon', iat: 1700000000 });

const SAMPLES: Record<string, string> = {
  'secret-aws': 'AKIAIOSFODNN7EXAMPLE',
  'secret-stripe-live': `sk_live_${'4eC39HqLyjWDarjtT1zdp7dc'}`,
  'secret-llm-key': `sk-ant-api03-${'A'.repeat(40)}`,
  'secret-google-oauth': `GOCSPX-${'a1B2c3D4e5F6g7H8i9J0k1L2m3N4'}`,
  'secret-private-key': '-----BEGIN RSA PRIVATE KEY-----\nMIIEow',
  'secret-supabase-service': SERVICE_JWT,
  'secret-database-url': 'postgres://shop:Xk29fh2LqP@db.prod-cluster.example.net:5432/shop',
  'secret-github': `ghp_${'a1B2c3D4e5'.repeat(3)}a1B2c3`,
  'secret-slack': `xoxb-${'123456789012'}-1234567890123-AbCdEfGhIjKlMnOpQrStUvWx`,
  'secret-sendgrid': `SG.${'a'.repeat(22)}.${'B'.repeat(43)}`,
  'secret-webhook': `https://hooks.slack.com/services/T0123ABCD/B0456EFGH/${'x'.repeat(24)}`,
};

function wrap(value: string): string {
  return `!function(){var e="${value}";console.log(e)}();`;
}

describe('findSecrets', () => {
  for (const [id, value] of Object.entries(SAMPLES)) {
    it(`detects ${id} with masked evidence`, () => {
      expect(findSecrets(wrap(value))).toEqual([{ id, evidence: `${value.slice(0, 6)}••••` }]);
    });
  }

  it('detects the sk-proj- prefix as an LLM key', () => {
    expect(findSecrets(wrap(`sk-proj-${'x'.repeat(48)}`))).toEqual([{ id: 'secret-llm-key', evidence: 'sk-pro••••' }]);
  });

  it('detects the sb_secret_ format as a Supabase service key', () => {
    expect(findSecrets(wrap(`sb_secret_${'Q'.repeat(32)}`))).toEqual([{ id: 'secret-supabase-service', evidence: 'sb_sec••••' }]);
  });

  it('never puts more than the first 6 characters of a secret in the evidence', () => {
    const text = Object.values(SAMPLES).map(wrap).join('\n');
    for (const { evidence } of findSecrets(text)) {
      expect(evidence.endsWith('••••')).toBe(true);
      expect(evidence.length).toBe(10);
    }
  });

  it('detects a PGP private key block', () => {
    expect(findSecrets('-----BEGIN PGP PRIVATE KEY BLOCK-----\nlQOY')).toEqual([{ id: 'secret-private-key', evidence: '-----B••••' }]);
  });

  it('stays fast on 512 KB of dense well-formed JWT shapes', () => {
    const shape = `${jwt({ sub: 'x'.repeat(40) })} `;
    const text = shape.repeat(Math.ceil(524288 / shape.length)).slice(0, 524288);
    const started = performance.now();
    expect(findSecrets(text)).toEqual([]);
    expect(findBackends(`https://abcdefghijklmnopqrst.supabase.co ${text}`)).toEqual({});
    expect(performance.now() - started).toBeLessThan(250);
  });

  it('returns one result per check, the first occurrence', () => {
    const text = wrap('AKIAAAAAAAAAAAAAAAAA') + wrap('AKIABBBBBBBBBBBBBBBB');
    expect(findSecrets(text)).toEqual([{ id: 'secret-aws', evidence: 'AKIAAA••••' }]);
  });

  it('ignores public-by-design keys', () => {
    const text = [
      wrap(`AIzaSy${'D'.repeat(33)}`),
      wrap(ANON_JWT),
      wrap(`sb_publishable_${'P'.repeat(32)}`),
    ].join('');
    expect(findSecrets(text)).toEqual([]);
  });

  it('ignores malformed JWT-looking strings', () => {
    expect(findSecrets(wrap(`eyJhbGciOiJIUzI1NiJ9.eyJ${'%'.repeat(5)}not-base64.${'s'.repeat(20)}`))).toEqual([]);
    expect(findSecrets(wrap(`eyJhbGciOiJIUzI1NiJ9.eyJ${'_'.repeat(30)}.${'s'.repeat(20)}`))).toEqual([]);
  });

  it('detects secret-looking keys in __NEXT_DATA__', () => {
    const html = '<script id="__NEXT_DATA__" type="application/json">{"props":{"env":{"NEXT_PUBLIC_URL":"https://x","DB_PASSWORD":"hunter2"}}}</script>';
    expect(findSecrets(html)).toEqual([{ id: 'next-data-env', evidence: 'DB_PAS••••' }]);
  });

  it('ignores empty or non-secret keys in __NEXT_DATA__ and the same keys outside it', () => {
    const html = '<script id="__NEXT_DATA__" type="application/json">{"props":{"STRIPE_SECRET":"","PUBLIC_KEY":"abc"}}</script>'
      + '<script>var c={"API_SECRET":"zzz"}</script>';
    expect(findSecrets(html)).toEqual([]);
  });

  it('only returns ids that exist in the catalog as bundle checks', () => {
    const text = Object.values(SAMPLES).map(wrap).join('')
      + wrap(`sk-proj-${'x'.repeat(48)}`)
      + '<script id="__NEXT_DATA__">{"A_SECRET":"v"}</script>';
    const found = findSecrets(text);
    expect(found.length).toBe(Object.keys(SAMPLES).length + 1);
    for (const { id } of found) expect(getCheck(id)?.probe.kind).toBe('bundle');
  });

  it('detects the newer OpenAI key prefixes, fine-grained GitHub tokens and Discord webhooks', () => {
    for (const [value, id] of [
      [`sk-svcacct-${'A'.repeat(40)}`, 'secret-llm-key'], [`sk-admin-${'A'.repeat(40)}`, 'secret-llm-key'],
      [`github_pat_${'A'.repeat(82)}`, 'secret-github'],
      [`https://discord.com/api/webhooks/123456789012345678/${'a'.repeat(68)}`, 'secret-webhook'],
    ]) expect(findSecrets(wrap(value)).map(r => r.id), value).toEqual([id]);
  });

  it('ignores lookalikes of the new key formats', () => {
    for (const value of [`ghp_${'a'.repeat(20)}`, `xghp_${'a'.repeat(36)}`, 'SG.short.key', 'https://hooks.slack.com/services/', 'xoxb-short'])
      expect(findSecrets(wrap(value)), value).toEqual([]);
  });

  it('detects database URLs of each engine but not placeholders or local databases', () => {
    for (const url of ['mysql://root:s3cr3t@10.0.0.5/app', 'mongodb+srv://app:pw9@cluster0.ab1cd.mongodb.net/db', 'rediss://default:tok@cache.example.io:6380'])
      expect(findSecrets(wrap(url)).map(r => r.id), url).toEqual(['secret-database-url']);
    for (const url of [
      'postgres://user:pass@localhost:5432/db', 'postgres://app:pw@127.0.0.1/db', 'postgres://${user}:${password}@${host}/db',
      'postgres://db.example.net/shop', 'https://user:pw@example.com/',
    ]) expect(findSecrets(wrap(url)), url).toEqual([]);
  });

  it('stays fast on 512 KB of hostile input', () => {
    const hostile = [
      'eyJ'.repeat(180_000),
      'AKIA'.repeat(130_000),
      'sk_live_'.repeat(65_000),
      `${'eyJa.'.repeat(100_000)}`,
      `<script id="__NEXT_DATA__">${'"AAAA":'.repeat(75_000)}`,
      `.from('${'a'.repeat(500_000)}`,
      `collection(${'a'.repeat(500_000)}`,
      `https://${'a'.repeat(500_000)}`,
      'postgres://a:'.repeat(40_000),
      `mysql://${'a'.repeat(64)}:${':'.repeat(500_000)}`,
      'xoxb-'.repeat(100_000),
      `SG.${'a'.repeat(22)}.`.repeat(20_000),
      'https://hooks.slack.com/services/T'.repeat(14_000),
    ];
    const started = performance.now();
    for (const text of hostile) {
      findSecrets(text);
      findBackends(text);
    }
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('secretsChecks', () => {
  it('declares every bundle check from the brief', () => {
    expect(secretsChecks.map(c => c.id).sort()).toEqual([
      'next-data-env', 'secret-aws', 'secret-database-url', 'secret-github', 'secret-google-oauth', 'secret-llm-key',
      'secret-private-key', 'secret-sendgrid', 'secret-slack', 'secret-stripe-live', 'secret-supabase-service',
      'secret-webhook', 'sourcemap',
    ]);
    for (const c of secretsChecks) expect(c.probe).toEqual({ kind: 'bundle' });
    expect(secretsChecks.filter(c => c.id.startsWith('secret-')).every(c => c.severity === 'critical')).toBe(true);
    expect(getCheck('sourcemap')?.severity).toBe('medium');
    expect(getCheck('next-data-env')?.severity).toBe('high');
  });
});

describe('findBackends', () => {
  const REF = 'abcdefghijklmnopqrst';

  it('extracts the Supabase URL, the anon JWT and the tables', () => {
    const text = `const s=createClient("https://${REF}.supabase.co","${ANON_JWT}");`
      + `s.from('orders').select();s.from("profiles");s.from(\`orders\`)`;
    expect(findBackends(text)).toEqual({
      supabase: { url: `https://${REF}.supabase.co`, key: ANON_JWT, tables: ['orders', 'profiles'] },
    });
  });

  it('does not take Array, Buffer, typed array, Object or storage .from calls as tables', () => {
    const text = `createClient("https://${REF}.supabase.co","${ANON_JWT}");`
      + 'Array.from("abc");Buffer.from("hello");Uint8Array.from("x");Object.from("y");s.storage.from("avatars");s.from("orders")';
    expect(findBackends(text).supabase?.tables).toEqual(['orders']);
  });

  it('accepts the sb_publishable_ key format', () => {
    const key = `sb_publishable_${'P'.repeat(32)}`;
    const text = `createClient("https://${REF}.supabase.co","${key}")`;
    expect(findBackends(text).supabase?.key).toBe(key);
  });

  it('never returns a service key as the Supabase key', () => {
    const text = `createClient("https://${REF}.supabase.co","${SERVICE_JWT}");x="sb_secret_${'Q'.repeat(32)}"`;
    expect(findBackends(text).supabase).toBeUndefined();
  });

  it('ignores hosts that only look like a Supabase project', () => {
    for (const host of [`${REF}.supabase.co.evil.com`, `${REF}x.supabase.co`, 'short.supabase.co', `${REF}.supabase.com`]) {
      expect(findBackends(`createClient("https://${host}","${ANON_JWT}")`).supabase).toBeUndefined();
    }
  });

  it('extracts the Firebase config and collections', () => {
    const text = 'const app=initializeApp({apiKey:"AIzaSyDOCAbC123dEf456GhI789jKl012-MnOpq",authDomain:"demo-app.firebaseapp.com",'
      + 'projectId:"demo-app",storageBucket:"demo-app.appspot.com",databaseURL:"https://demo-app-default-rtdb.firebaseio.com"});'
      + 'getDocs(collection(db, \'users\'));db.collection("posts");collection(o,"users");';
    expect(findBackends(text)).toEqual({
      firebase: {
        projectId: 'demo-app',
        apiKey: 'AIzaSyDOCAbC123dEf456GhI789jKl012-MnOpq',
        databaseURL: 'https://demo-app-default-rtdb.firebaseio.com',
        storageBucket: 'demo-app.appspot.com',
        collections: ['users', 'posts'],
      },
    });
  });

  it('reads a quoted JSON Firebase config with a regional database', () => {
    const text = '{"apiKey":"AIzaSyDOCAbC123dEf456GhI789jKl012-MnOpq","projectId":"demo-app",'
      + '"databaseURL":"https://demo-app-default-rtdb.europe-west1.firebasedatabase.app"}';
    expect(findBackends(text).firebase).toEqual({
      projectId: 'demo-app',
      apiKey: 'AIzaSyDOCAbC123dEf456GhI789jKl012-MnOpq',
      databaseURL: 'https://demo-app-default-rtdb.europe-west1.firebasedatabase.app',
      collections: [],
    });
  });

  it('caps each name list at MAX_BACKEND_NAMES and drops invalid names', () => {
    const many = Array.from({ length: MAX_BACKEND_NAMES + 5 }, (_, i) => `s.from('t${i}')`).join(';');
    const text = `createClient("https://${REF}.supabase.co","${ANON_JWT}");s.from('bad-name');s.from('${'x'.repeat(64)}');${many}`;
    const tables = findBackends(text).supabase!.tables;
    expect(tables.length).toBe(MAX_BACKEND_NAMES);
    expect(tables[0]).toBe('t0');
    expect(tables.every(t => /^[A-Za-z0-9_]{1,63}$/.test(t))).toBe(true);
  });

  it('returns nothing when the text declares no backend', () => {
    expect(findBackends('console.log("hello")')).toEqual({});
  });
});

describe('findNextVersion', () => {
  it('reads the version Next.js sets on window.next, in either router', () => {
    expect(findNextVersion('r()}window.next={version:"15.5.27",appDir:!0},("function"')).toBe('15.5.27');
    expect(findNextVersion('window.next = {version: "14.3.0-canary.87", router: r}')).toBe('14.3.0-canary.87');
  });

  it('ignores anything that is not a strict version', () => {
    expect(findNextVersion('window.next={version:"15.5.27<img>"}')).toBeUndefined();
    expect(findNextVersion('t.version="19.2.0-canary-0bdb9206-20250818"')).toBeUndefined();
  });
});
