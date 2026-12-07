# GudBot

Send a good bot before the bad ones arrive. Paste a domain at **https://nxo-gudbot.pages.dev** and GudBot looks at
the site the way an attacker's crawler would, then tells you what it found and how to close each finding, in Spanish
or English.

It is made for people who ship sites fast (often with an AI agent writing the code) and never got a security review.

## What it checks

- Files that should not be public: `.env`, `.git`, backups and SQL dumps, logs, credentials, directory listings.
- Framework leftovers for Laravel, PHP, WordPress, Next.js, Vite, Django and FastAPI: debug pages, admin panels,
  source maps, and Next.js versions with published advisories.
- Open API internals: GraphQL introspection, Swagger/OpenAPI docs, actuators, profilers.
- Security headers, HTTPS redirect, cookie flags, CORS and `security.txt`.
- SPF, DMARC and CAA records.
- Keys leaked in the page and its JavaScript bundles, and Supabase or Firebase projects open to anonymous reads.
- An informative section on how the site treats AI crawlers.

## How it behaves

- It only reads: `GET` and `HEAD` requests and DNS-over-HTTPS lookups. No forms, no `POST`, no malformed input.
- Secret values are never shown or stored; evidence is masked.
- There are no accounts. It logs which domains are checked and which checks fail, with a one-way hash of the
  visitor's network instead of their IP, to see how it is used and to stop abuse.
- A report is stored only if you click "Copy share link", and then for 30 days, without evidence.
- It is a basic outside-in check, not an audit or a penetration test. A clean report does not mean a site is secure.

**Only scan sites you own or are allowed to test.** If you find something exposed on someone else's site, tell the
owner privately, for example through the contact in its `/.well-known/security.txt`.

## Run it locally

Requires Node.js 22.12 or newer.

```sh
npm install
npm test
cp .dev.vars.example .dev.vars
cp .env.example .env
npm run build
npm run preview      # http://localhost:8788
```

The example files use Cloudflare's public Turnstile test keys, so no account is needed. The local stack refuses to
scan private hosts; to try checks against a deliberately vulnerable site, use the fixture server in the tests.

## Deploy your own

It runs on Cloudflare Pages with Pages Functions and one KV namespace, within the free plan.

1. `npx wrangler login`, then create the project and the KV namespace, and put the namespace id in `wrangler.toml`:

   ```sh
   npx wrangler pages project create <your-project> --production-branch main
   npx wrangler kv namespace create KV
   ```

2. Create a Turnstile widget (Managed mode) for your hostname and set the secrets. `TOKEN_SECRET` is any long
   random value:

   ```sh
   npx wrangler pages secret put TURNSTILE_SECRET
   npx wrangler pages secret put TOKEN_SECRET
   ```

3. In `.env`, set `VITE_TURNSTILE_SITEKEY` to your widget's site key and `VITE_SITE_URL` to your public origin.
4. Point `USER_AGENT` in `src/shared/config.ts` at your own URL, so site owners know who is visiting.
5. `npm run build && npx wrangler pages deploy dist`

## Contributing

Suggestions, new checks and fixes are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md). To report a vulnerability in
GudBot itself, follow [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Use it, change it, fork it and run your own version.
