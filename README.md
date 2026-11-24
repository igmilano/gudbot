# GudBot

GudBot is a site where you paste a domain and a "good bot" reports what that site exposes to anyone on the
internet (downloadable files, leaked keys, open admin panels, missing security headers and other
misconfiguration) and how to close each finding. A separate, informative section shows how the site treats AI
crawlers. The interface is available in Spanish and English, and the whole thing runs on the Cloudflare free plan.

## What it does and does not do

- It only reads. Requests to the scanned site are `GET` and `HEAD`, plus DNS over HTTPS lookups for records such
  as SPF, DMARC and CAA. It never sends `POST` requests or malformed input. The few requests that go beyond a
  plain `GET` are a GraphQL introspection query sent as `GET`, a test `Origin` header for CORS, up to three AI
  crawler user-agents requesting `/`, and anonymous metadata reads against Supabase or Firebase projects found in
  the site's JavaScript.
- It is a basic outside-in review, not an audit or a penetration test. A clean report does not mean a site is
  secure.
- Secret values are never shown or stored. Evidence is trimmed and masked. The only raw content the service
  passes back to the browser is the scanned site's home page and up to 3 scripts that page loads, so the
  browser can look for leaked keys in them; no other file of the site can be read through it.
- There are no accounts and no scan history. Results live in the browser tab that ran the scan, unless the
  visitor clicks "Copy share link": that stores the report for 30 days under an unguessable `/r/<id>` link. A
  shared report holds only check ids, statuses and fixed codes; evidence lines and table or collection names are
  left out.
- Only scan sites you own or have permission to test.

## How it works

- **Cloudflare Pages** serves the static UI (Vite, TypeScript, no UI framework).
- **Pages Functions** under `functions/api/` are thin adapters around pure modules in `src/api/`. Every module
  receives `fetch` as a dependency, so tests can run against fakes or a local fixture server.
- **A scan is split into several calls** so each one stays inside the free plan's per-invocation limits:
  `POST /api/scan/start` (validation, Turnstile, rate limits, home page after up to 3 redirects within the same
  site, stack detection, header checks), then `POST /api/scan/batch` once per batch of up to 10 checks, then
  `POST /api/scan/bundle` for the home page and up to 3 JavaScript bundles it loads from exactly the same host,
  then `POST /api/scan/backend` if the bundles reveal a Supabase or Firebase project.
  `GET /api/stats` returns the daily counter.
- **Sharing a report** is `POST /api/report` with the scan token and the results, which returns `{ "id" }`, and
  `GET /api/report/<id>`, which returns the stored report as JSON, or as Markdown built from the catalog texts for
  `GET /api/report/<id>.md` or an `Accept: text/markdown` request (English, or Spanish with `?lang=es` or an
  `Accept-Language` starting with `es`), so a client that does not run JavaScript can read a shared link. The token is accepted until one hour
  (`SHARE_WINDOW_S`) after it expires and only from the same IP; host, stacks, server and bot come from the
  token, and the results must be catalog ids, statuses and AI codes only. The results themselves are assembled
  by the browser, so a visitor can still misstate them. Repeating the share of the same scan returns the same id.
  `/r/<id>` is the static UI (Pages serves `index.html` for unknown paths), which loads the report from the API.
- **A stateless signed token** returned by `start` ties the calls together. It carries the host, the detected
  stacks, the client IP and the paths of the home page and its bundles, and expires after 120 seconds. There is
  no server-side session. `bundle` fetches only a path listed in the token, and each one only once.
- **Checks are declarative data** in `src/catalog/`: each one says what to request and what response means the
  site is exposed. The engine in `src/engine/` runs them.
- **Secret detection in bundles runs in the browser.** The `bundle` function only returns a size-limited copy of
  the home page or of one of the scripts `start` listed; the regexes over it run client-side, so the server
  never spends CPU on large bodies.
- **The site's own security headers** (CSP, `X-Frame-Options`, HSTS and others) are set in `public/_headers`,
  which Cloudflare Pages applies to the static UI. Those rules do not reach Functions responses, so
  `functions/api/_middleware.ts` marks every `/api/*` response `X-Robots-Tag: noindex`.
- **KV** holds the per-IP limits, the per-host cooldown, the daily scan counter and shared reports
  (`report:<id>`, expiring after 30 days). Nothing else is stored.

```
src/
  api/       request handlers behind each function (start, batch, bundle, backend, stats, report)
  catalog/   the checks, one file per family (exposure, config, dns, laravel, wordpress, spa, ...)
  engine/    host guard, fetcher, matcher, token, Turnstile, rate limits, DNS and AI crawler probes
  shared/    constants (config.ts), types, key formats, bot drawing, UI strings, report grouping
  ui/        the browser app: scan flow, in-browser secret detection, rendering, translations
functions/
  api/       Pages Functions routes; each file wires one handler from src/api/
tests/
  api/ catalog/ engine/ shared/ ui/   unit and integration tests
  fixtures/  a local HTTP server with vulnerable, safe, catch-all and blocked variants
  helpers/   fakes for KV, DNS over HTTPS and the network
```

Tunable limits (batch size, body limit, timeouts, rate limits, daily cap) are constants in
`src/shared/config.ts`.

## Run it locally

Prerequisites: Node.js 22.12 or newer (required by Wrangler) and npm.

```sh
npm install
npm test            # unit and integration tests (Vitest)
npm run typecheck   # TypeScript for src/, tests/ and functions/
```

### UI only

```sh
npm run dev
```

This starts the Vite dev server on http://localhost:5173. Only the static UI works here: there are no
`/api` routes, so the daily counter and scans do not load.

### Full stack

The functions read their secrets from `.dev.vars`, and Vite reads the Turnstile site key from `.env` at build
time. Both example files contain Cloudflare's public Turnstile test keys, which always pass without showing the
widget. To see the widget as a visitor who must click would, set `VITE_TURNSTILE_SITEKEY` to
`3x00000000000000000000FF`, which forces an interactive challenge:

```sh
cp .dev.vars.example .dev.vars
cp .env.example .env
npm run build
npm run preview
```

`npm run preview` runs `wrangler pages dev dist` and serves the built UI and the functions on
http://localhost:8788, with a local simulation of KV that Wrangler keeps under `.wrangler/state` between runs
(delete that folder to reset the counters). No Cloudflare account or login is needed.
Rebuild after changing anything under `src/ui/`.

Quick checks from another terminal:

```sh
curl -s http://127.0.0.1:8788/api/stats
# {"day":"...","used":0,"total":0,"limit":300,"resetsAt":"..."}

curl -s -X POST http://127.0.0.1:8788/api/scan/start \
  -H 'content-type: application/json' \
  -d '{"host":"localhost","turnstile":"x"}'
# {"error":"invalid_host"}  (HTTP 400)
```

What works locally: the UI, the daily counter, rate limits and cooldowns against the local KV, and request
validation. What does not: scanning a local site. The host guard rejects single-label names such as `localhost`, IP
literals, explicit ports and any host that resolves to a private address, so a scan from the local stack always goes out to a real public host
(along with the DNS over HTTPS lookups and the Turnstile verification). Only scan your own sites. To test checks
against a deliberately vulnerable site, use the fixture server through `npm test`.

## Deploy your own

You need a Cloudflare account and Wrangler logged in (`npx wrangler login`).

1. Create a Pages project. The name must match `name` in `wrangler.toml` (change it there if you pick another):

   ```sh
   npx wrangler pages project create nxo-gudbot --production-branch main
   ```

2. Create a KV namespace and put the `id` it prints in the `[[kv_namespaces]]` block of `wrangler.toml`:

   ```sh
   npx wrangler kv namespace create KV
   ```

3. Create a Turnstile widget in the Cloudflare dashboard for your Pages hostname, in Managed mode. Note its site
   key and secret key. The UI renders it with `appearance: 'interaction-only'`, so most visitors never see it;
   it only appears, as a checkbox under the form, when Turnstile decides a visitor needs to click.

4. Set the two secrets of the Pages project. `TOKEN_SECRET` signs scan tokens; use a long random value:

   ```sh
   npx wrangler pages secret put TURNSTILE_SECRET
   npx wrangler pages secret put TOKEN_SECRET
   ```

5. Put your Turnstile site key in `.env` as `VITE_TURNSTILE_SITEKEY`, and your public origin as `VITE_SITE_URL`
   (see [Search engines and AI agents](#search-engines-and-ai-agents)). It is embedded in the UI at build time; if
   it is missing, the UI falls back to Cloudflare's test key, whose tokens your real `TURNSTILE_SECRET` rejects,
   so every scan fails with a captcha error.

6. Build and deploy:

   ```sh
   npm run build && npx wrangler pages deploy dist
   ```

The scanner identifies itself with the `USER_AGENT` constant in `src/shared/config.ts`, which points at
`https://nxo-gudbot.pages.dev`. Change it to your own URL so site owners know who is visiting.

## Free plan limits that shaped the design

- **100,000 function requests per day.** One scan is a handful of calls (`start`, a batch call per group of 10
  checks, up to 4 bundle calls, an optional backend call), so the request budget is not the bottleneck.
- **50 subrequests and 10 ms of CPU per invocation.** This is why a scan is split into batches of 10 checks,
  why only the first 4 KB of each probe response is read (64 KB for the home page), why every regex over site-controlled text must run in
  linear time (the catalog tests enforce it), and why secret detection in bundles runs in the browser.
- **1,000 KV writes per day.** Each admitted scan writes exactly 3 keys (IP counter, host cooldown, daily stats)
  and rejected scans write nothing. With a daily cap of 300 scans (`DAILY_LIMIT`), that is at most 900 writes.
  Sharing a report writes one more key, at most once per scan, so a day where most scans are shared can reach
  the limit; past it, both scans and shares answer `503`.
- **1 KV write per second to the same key.** Every scan writes the shared `stats` key, so two scans admitted in
  the same second can make the second write fail.

When the daily cap is reached, `start` answers `429` with `{"error":"quota","retryAfterS":...}` and the UI says
that today's bots are used up, with a countdown to the reset at 00:00 UTC. When KV fails to read or write
(including the per-key limit above), `start` answers `503` with `{"error":"unavailable","retryAfterS":3}` and
the UI asks to try again in a few seconds; nothing is retried automatically. The per-IP limit uses rolling windows
(`IP_LIMITS` in `src/shared/config.ts`): 6 scans in 10 minutes, 12 in 30 minutes and 20 in an hour, kept as one
KV value per IP so a scan still costs a single write for it; IPv6 clients are counted per `/64` prefix. The per-host limit allows one scan every 120 seconds. They answer `429` with `rate_ip` and `cooldown`.
Every answer that carries `retryAfterS` also sends it as a `Retry-After` header.

## Search engines and AI agents

The site is kept out of search engines until it has its own domain. Everything that needs the public origin
(canonical link, Open Graph, JSON-LD, the links in `llms.txt`) takes it from `VITE_SITE_URL` at build time,
which defaults to `https://nxo-gudbot.pages.dev`; `vite.config.ts` fills it in wherever `%SITE_URL%` appears
in `index.html` and `llms.txt`. The scanner's `USER_AGENT` in `src/shared/config.ts` is separate, since the
functions are not built by Vite.

**Allowing indexing.** Delete the `X-Robots-Tag: noindex` line under `/*` in `public/_headers`. That is the
only switch: `robots.txt` already lets crawlers in, `/r/*` keeps its own `noindex` rule there, and `/api/*`
gets `noindex` from `functions/api/_middleware.ts`. Set `VITE_SITE_URL` to the new domain and rebuild first.

Other choices:

- **robots.txt** lets every crawler read the site, AI crawlers included, and only keeps them out of `/api/`
  (except `/api/report/`, so an agent that honors robots.txt can still read a shared report). This matches
  the advice GudBot gives other sites: do not exclude agents you want to read you. Indexing is not controlled
  there, because a crawler that may not fetch a page never sees its `noindex`.
- **No sitemap.xml.** There is one indexable URL, already linked as canonical; a sitemap would add nothing,
  and while the site is `noindex` it would list a URL that asks not to be indexed.
- **Languages.** The language is chosen in the browser at a single URL, so there is no `hreflang`: it needs
  one URL per language. The head metadata is in English, matching what a crawler's browser renders, and the
  static copy in `index.html` has an English part and a short Spanish part marked `lang="es"`.
- **Static copy.** `index.html` carries a real headline and description of what GudBot checks, for crawlers,
  agents and visitors without JavaScript. With JavaScript the copy is hidden from the first paint
  (`@media (scripting: enabled)`) and the app replaces it, so it never flashes or shifts the layout.
- **`/llms.txt`** follows the [llms.txt](https://llmstxt.org/) format: what GudBot checks, its limits, its
  privacy stance, and how an agent can use it. Scans always need Turnstile in a browser; an agent without
  one can read shared reports through the Markdown endpoint and the daily counter through `/api/stats`, and
  every error code is listed with how to back off. `index.html` points to it with `rel="describedby"`.
  The limits it states are checked against `src/shared/config.ts` by `tests/site.test.ts`.

## Adding a check

A check is one entry in the matching family file under `src/catalog/` (for example `exposure.ts`,
`config.ts`, `laravel.ts`, `wordpress.ts`). Its fields:

- `id`: unique, stable identifier.
- `name`: short neutral label in `es` and `en` (40 characters or less, no trailing period).
- `title`: the finding as the report shows it, in `es` and `en`.
- `why`: why it matters, in `es` and `en`.
- `fix`: a generic fix in both languages, plus optional `nginx`, `apache` and `caddy` snippets.
- `severity`: `critical`, `high`, `medium`, `low` or `info`.
- `stacks`: `['*']`, or the stacks it applies to (`laravel`, `php`, `wordpress`, `next`, `vite`, `django`,
  `fastapi`).
- `probe`: what to request, usually `{ kind: 'http', path }`.
- `match`: when the check fails. Its fields:
  - `failWhen`: `'match'` fails when the matcher holds (an exposed file); `'no-match'` fails when it does not
    (a missing header or `security.txt`).
  - `status`: the statuses the matcher accepts; `[200]` when left out.
  - `bodyRegex`: a regex over the first 4 KB of the body, run with the `m` flag. Use `AT_START` from
    `src/catalog/shared.ts` to pin a match to the first byte.
  - `notHtml`: the response must not be an HTML page, which keeps catch-all pages from matching.
  - `header`: one header matcher (`{ name, regex? }`) or a list that must all hold.
  - `anyHeader`: a list of header matchers of which at least one must hold.
  - `noEvidence`: report the finding without an evidence line, for content that cannot be masked, such as
    binary files.

  Critical and high checks must match on content: a bare `200` is never a finding.

The `httpCheck` helper in `src/catalog/shared.ts` builds an HTTP check from those fields. A real entry from
`src/catalog/laravel.ts`:

```ts
const toolTitle = (name: string) => `<title>${name}(?: - [^<\\n]{0,200})?</title>`;

httpCheck('laravel-horizon', { es: 'Laravel Horizon', en: 'Laravel Horizon' }, ['laravel'], 'high', '/horizon',
  { failWhen: 'match', bodyRegex: toolTitle('Horizon') },
  { es: 'Horizon está abierto al público', en: 'Horizon is open to the public' },
  {
    es: 'Horizon muestra tus colas y los datos de cada trabajo, y deja reintentar o borrar trabajos fallidos.',
    en: 'Horizon shows your queues and the data of every job, and lets anyone retry or delete failed jobs.',
  },
  {
    generic: {
      es: 'Definí el gate viewHorizon para que solo entren usuarios autorizados y revisá que APP_ENV no sea local en producción.',
      en: 'Define the viewHorizon gate so only authorized users get in and make sure APP_ENV is not local in production.',
    },
  }),
```

Then add a route that answers the way a vulnerable site would to `tests/fixtures/routes.ts`, in the matching
group of `VULNERABLE`:

```ts
'/horizon': { headers: HTML, body: toolPage('Horizon - Shop', 'horizon') },
```

That is all the wiring needed. `tests/catalog/fixtures.test.ts` runs every HTTP check against the fixture
server and expects it to fail on the vulnerable site, pass on the safe site, not fail on a site that answers
`200` to everything, and stay unverified on a site that answers `403` to everything.
`tests/catalog/catalog.test.ts` checks unique ids and names, texts in both languages, the content-matcher rule
for critical and high checks, and that every regex runs in linear time on adversarial input.

## Responsible use

GudBot makes the same requests any visitor or crawler could make, but pointing it at a site you do not own
can still be unwelcome or, in some places, unlawful. Scan your own sites, or sites whose owners have asked you
to. If you find something exposed on someone else's site, tell the owner privately, for example through the
contact in its `/.well-known/security.txt`.

The backend probe reads anonymous metadata from the Supabase or Firebase project named in the site's scripts.
It cannot verify that the project belongs to the scanned site: a page could name someone else's project, and
the probe would then look at that project instead.
