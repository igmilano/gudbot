// Prints how GudBot is being used, from the Workers Analytics Engine dataset the scan API writes to.
// Needs CLOUDFLARE_ACCOUNT_ID and a CLOUDFLARE_API_TOKEN with the "Account Analytics: Read" permission, in .env or the environment.
// Usage: npm run usage [days]   (default 7)

const DATASET = 'gudbot_usage';
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
const days = Number(process.argv[2] ?? 7);

if (!account || !token) {
  console.error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (Account Analytics: Read) in .env or the environment.');
  process.exit(1);
}
if (!Number.isInteger(days) || days < 1 || days > 90) {
  console.error('Days must be a whole number from 1 to 90.');
  process.exit(1);
}

const since = `timestamp > NOW() - INTERVAL '${days}' DAY`;
const starts = `FROM ${DATASET} WHERE blob1 = 'start' AND ${since}`;
const fails = `FROM ${DATASET} WHERE blob1 = 'fail' AND ${since}`;

const QUERIES = [
  ['Scans per day', `SELECT toStartOfDay(timestamp) AS day, SUM(_sample_interval) AS scans ${starts} GROUP BY day ORDER BY day`],
  ['Most checked domains', `SELECT blob2 AS domain, SUM(_sample_interval) AS scans ${starts} GROUP BY domain ORDER BY scans DESC LIMIT 30`],
  ['Most failed checks', `SELECT blob4 AS check, SUM(_sample_interval) AS fails, COUNT(DISTINCT blob2) AS domains ${fails} GROUP BY check ORDER BY domains DESC LIMIT 30`],
  ['Clients by distinct domains (many may mean scanning sites that are not theirs)',
    `SELECT blob3 AS client, COUNT(DISTINCT blob2) AS domains, SUM(_sample_interval) AS scans ${starts} GROUP BY client ORDER BY domains DESC LIMIT 15`],
  ['Latest scans', `SELECT timestamp, blob2 AS domain, blob3 AS client, blob4 AS stacks ${starts} ORDER BY timestamp DESC LIMIT 30`],
];

async function query(sql) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/analytics_engine/sql`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: `${sql} FORMAT JSON`,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text).data;
}

for (const [title, sql] of QUERIES) {
  console.log(`\n${title} (last ${days} days)`);
  const rows = await query(sql);
  if (rows.length === 0) console.log('  none');
  else console.table(rows);
}
