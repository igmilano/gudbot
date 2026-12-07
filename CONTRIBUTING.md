# Contributing

Open an issue to suggest a check or report a false positive, or send a pull request.

```sh
npm install
npm test            # Vitest, including a local fixture server with vulnerable and safe sites
npm run typecheck
npm run dev         # UI only, http://localhost:5173
```

## Ground rules

- GudBot only reads. A check may send `GET` or `HEAD` requests, never `POST`, forms or malformed input.
- Every user-facing text exists in Spanish and English.
- Critical and high checks must match on content: a bare `200` is never a finding.
- Regexes run on text the scanned site controls, so they must run in linear time. The catalog tests enforce it.
- Never show or store a secret value; evidence is masked.

## Adding a check

Checks are data. Add an entry to the matching family file in `src/catalog/` (`exposure.ts`, `config.ts`,
`laravel.ts`, `wordpress.ts`, ...). The `httpCheck` helper in `src/catalog/shared.ts` builds one:

```ts
httpCheck('laravel-horizon', { es: 'Laravel Horizon', en: 'Laravel Horizon' }, ['laravel'], 'high', '/horizon',
  { failWhen: 'match', bodyRegex: toolTitle('Horizon') },
  { es: 'Horizon está abierto al público', en: 'Horizon is open to the public' },
  {
    es: 'Horizon muestra tus colas y los datos de cada trabajo, y deja reintentar o borrar trabajos fallidos.',
    en: 'Horizon shows your queues and the data of every job, and lets anyone retry or delete failed jobs.',
  },
  {
    generic: {
      es: 'Definí el gate viewHorizon para que solo entren usuarios autorizados.',
      en: 'Define the viewHorizon gate so only authorized users get in.',
    },
  }),
```

The arguments are the id, a short name, the stacks it applies to (`['*']` for all), the severity, the path, the
matcher, the finding's title, why it matters and how to fix it. The matcher fails on `'match'` (an exposed file) or
`'no-match'` (a missing header), and can test the status, a body regex over the first 4 KB, headers, and whether the
response is HTML.

Then add a route that answers the way a vulnerable site would to `VULNERABLE` in `tests/fixtures/routes.ts`:

```ts
'/horizon': { headers: HTML, body: toolPage('Horizon - Shop', 'horizon') },
```

`tests/catalog/fixtures.test.ts` runs every check against the fixture server and expects it to fail on the vulnerable
site, pass on the safe one, and not fail on sites that answer `200` or `403` to everything.

## Commits

Small commits with messages like `feat(catalog): add laravel horizon check`. If a change needs preparation (a rename,
an extracted helper), land it in its own commit first.
