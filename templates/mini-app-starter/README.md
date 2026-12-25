# __SLUG_TITLE__

A mini app living at `apps/__SLUG__` in this workspace, served under `/__SLUG__/` on
the shared domain. Scaffolded from `templates/mini-app-starter` by `pnpm new-app` —
sign-in (through the host console and Pocket ID), REST API, SQLite (D1), and real-time
WebSocket updates are already wired.

## Everyday commands

From this directory (`apps/__SLUG__`):

```bash
pnpm dev                     # dev servers
pnpm build                   # build shared, then client
pnpm db:generate-migrations  # regenerate migrations after editing server/src/db/schema.ts
pnpm db:run-migrations       # apply migrations to the local D1
```

The local D1 needs no Cloudflare account (`database_id = "local"`); `pnpm new-app`
already ran the initial migrations.

Sign-in is served by the host console, so run it alongside in another terminal:
`cd ../console && pnpm dev`. Locally "Sign in" signs you in as a made-up admin; to be
someone else, open `http://localhost:5173/api/auth/dev-login?name=Ada&groups=family`.

## Who can do what

Decided by Pocket ID groups, not by anything in this app's database:

- only members of the groups in `ALLOWED_GROUPS` can use the app (in `alchemy.run.ts`,
  and `wrangler.toml` for dev). It starts as `admins` only; the list is exhaustive, so
  admins get in only while they are listed, and an empty list lets nobody in;
- members of `__SLUG__-admins`, and of the site-wide `admins` group, are its admins.

## Building features

See [CLAUDE.md](./CLAUDE.md) for the architecture (auth, database, WebSockets, API) and
[`../../docs/mini-app-examples.md`](../../docs/mini-app-examples.md) for reference apps
to learn patterns from.

## Deploy

```bash
# pnpm new-app already created .env from apps/console's deploy creds when they
# existed; otherwise: cp .env.example .env, fill in CLOUDFLARE_ACCOUNT_ID and use
# the SAME ALCHEMY_STATE_TOKEN as apps/console (one token per Cloudflare account).
# .env is prod only; dev reads .env.dev (see docs/secrets.md)
pnpm exec alchemy configure  # one-time Cloudflare API token setup (alchemy is a devDep)
pnpm run deploy:cloudflare
```

Routes on the shared domain attach automatically once `ALLOWED_PRODUCTION_ORIGIN` in
`alchemy.run.ts` is your real domain — edit the literal in this app's `alchemy.run.ts`
(and in `templates/mini-app-starter/alchemy.run.ts` so future apps inherit it).

Then add the app's card to the host console's landing grid: follow **"Add it to the
landing grid"** in
[`../console/docs/hosting-a-mini-app.md`](../console/docs/hosting-a-mini-app.md).

## Troubleshooting

- "Sign in" does nothing useful or 404s in dev: the host console isn't running
  (`cd ../console && pnpm dev`).

- The worker serves under the subpath — in dev the API is at
  `http://localhost:<worker-port>/__SLUG__/api`, not `/api` (Hono `basePath`).
- Port already in use: see
  [`../../docs/port-troubleshooting.md`](../../docs/port-troubleshooting.md).
