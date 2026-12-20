# Console And Mini Apps Template

A starter template for hosting a family of mini apps for a group of people on one
domain — a **host console** (landing grid + sign-in) plus as many **mini apps** as you
scaffold, each an independent Cloudflare Worker, all in one pnpm workspace.

Members sign in once with a passkey through [Pocket ID](https://pocket-id.org), a small
sign-in service you host yourself, and are signed in to every app. Human admins manage
members and **groups** in Pocket ID; the apps decide what someone may do from their
groups.

Built with React 19, Vite 7, Tailwind 4 (client) · Hono, Drizzle, Cloudflare D1 +
Durable Objects (server) · [Alchemy](https://alchemy.run) (deploys) ·
Pocket ID over OpenID Connect (sign-in).

Pocket ID is the one piece that does **not** run on Cloudflare — it needs a container
or VM of its own. See
[`apps/console/docs/pocket-id-setup.md`](apps/console/docs/pocket-id-setup.md).

```
apps/
  console/            Host worker — landing grid at /, sign-in for every app.
packages/
  auth/               Session verification + auth middleware, shared by every app.
templates/
  mini-app-starter/   The starter new apps are generated from. Yours to edit.
scripts/
  new-app.ts          pnpm new-app <slug>      — scaffold a mini app
  setup-project.ts    pnpm setup-project name  — one-time setup: name, creds, origin, repo link
docs/                 Shared reference docs (examples, troubleshooting)
docker-compose.pocket-id.yml   A local Pocket ID, for trying the real sign-in flow
```

Each app is a self-contained trio of packages (`client` / `server` / `shared`) with its
own `wrangler.toml` and `alchemy.run.ts`, so **apps deploy independently** — the
monorepo changes how they're developed, not how they ship.

## Use this template

1. Click **Use this template** on GitHub (or fork), then clone your copy.
2. Install and run the setup wizard:

   ```bash
   pnpm install
   pnpm setup-project
   ```

   Run from a terminal, it walks you through the settings — project name,
   `ALCHEMY_STATE_TOKEN` (press Enter to generate one), `CLOUDFLARE_ACCOUNT_ID`,
   production origin, your fork's GitHub URL, and your Pocket ID address and client
   ID — and everything but the name is skippable. It rewrites the package scope
   (`@my-space/*`), Cloudflare resource names (`my-space-dev`), and display strings
   ("Welcome to My Space") in one shot, writes the deploy creds to
   `apps/console/.env`, generates the production session keypair (private half in
   that `.env`, public half in the console's and the template's `alchemy.run.ts`),
   and prints a checklist of anything left.

   Every question can also be answered up front — the positional name plus
   `--alchemy-state-token`, `--cloudflare-account-id`,
   `--allowed-production-origin`, `--github-url`, `--pocket-id-issuer`, and
   `--pocket-id-client-id` — and any flag you pass skips its question. Non-interactive runs (CI, Claude Code) never prompt: they use the
   flags as given, and anything unset lands on the closing checklist instead.

   ```bash
   pnpm setup-project my-space \
     --allowed-production-origin https://my.domain \
     --github-url https://github.com/you/your-fork
   ```

   Setup is one-time — the name defaults to the repo directory, and re-running on
   an already-set-up project errors out; later changes are plain file edits (the
   error message says which files).

   Run `setup-project` **before** scaffolding any apps — `new-app` bakes the
   workspace name into everything it generates.
3. Run the host console:

   ```bash
   cd apps/console
   pnpm dev             # worker :8787, vite :5173
   ```

   No Pocket ID is needed locally: "Sign in" signs you in as a made-up admin.

Requires Node >= 22 (`.nvmrc`) and pnpm 10.

## Everyday commands

| Command | What it does |
|---|---|
| `cd apps/<app> && pnpm dev` | Run an app (console is worker :8787, vite :5173) |
| `pnpm build` | Build every app (from the root) |
| `pnpm typecheck` | Typecheck every app (from the root) |
| `pnpm new-app <slug>` | Scaffold a new mini app |
| `pnpm setup-project [name] [--alchemy-state-token <value>] [--cloudflare-account-id <id>] [--allowed-production-origin <url>] [--github-url <url>] [--pocket-id-issuer <url>] [--pocket-id-client-id <id>]` | One-time project setup: name, deploy creds, prod origin, footer repo link, Pocket ID, session key (a wizard when run interactively) |

Each app claims its own worker + vite port pair (console is 8787/5173, the next app
gets 8788/5174, and so on). Anything app-specific runs from the app's directory,
e.g. `cd apps/check-in && pnpm run db:generate-migrations`.

Sign-in is served by the console, so keep `cd apps/console && pnpm dev` running in
another terminal while you work on a mini app.

## Adding a mini app

```bash
pnpm new-app check-in
```

This copies `templates/mini-app-starter` into `apps/check-in`, rescopes its packages to
`@<workspace>/check-in-*`, names its Cloudflare resources
`<workspace>-check-in-mini-app`, claims a free port pair, wires the full `/check-in/`
subpath serving (Vite base + proxy, router basename, Hono basePath, Alchemy routes),
adds the root tsconfig reference, installs, and runs the app's local D1 migrations.
`cd apps/check-in && pnpm dev` works immediately.

The new app already trusts the console's session: `c.var.principal` in its routes is
the signed-in member, with their Pocket ID groups. Members of `<slug>-admins` (or the
site-wide `admins`) administer it, and setting `REQUIRED_GROUP` restricts it to one
group.

It ends with a short checklist; the one manual step is **adding the app's card to the
landing grid** — follow "Add it to the landing grid" in
[`apps/console/docs/hosting-a-mini-app.md`](apps/console/docs/hosting-a-mini-app.md).

## Deployment

Apps deploy independently to Cloudflare's free tier:

```bash
cd apps/console
# pnpm setup-project already wrote ALCHEMY_STATE_TOKEN, the session key (and
# CLOUDFLARE_ACCOUNT_ID, if you gave one) to .env, and new-app copies the deploy
# creds into each app it scaffolds — missing something? see .env.example's comments
pnpm exec alchemy configure   # once: Cloudflare API token

pnpm run deploy:cloudflare    # per app: build + deploy
```

The console needs Pocket ID before its first deploy: host it, create an OIDC client
for the site, set `POCKET_ID_ISSUER` / `POCKET_ID_CLIENT_ID` in
`apps/console/alchemy.run.ts` and `POCKET_ID_CLIENT_SECRET` in `apps/console/.env` —
[`apps/console/docs/pocket-id-setup.md`](apps/console/docs/pocket-id-setup.md) walks
through it. Deploy the console first, then the apps.

`ALCHEMY_STATE_TOKEN` is a secret you invent yourself (not fetched from anywhere) —
it guards the small state Worker Alchemy deploys to your Cloudflare account. One
token per account: if you already deployed another Alchemy project there, reuse that
token (the `setup-project` wizard asks for it and generates one only if you press
Enter; a non-interactive run without the flag leaves it as a checklist item).

Path-based routing (`<domain>/<slug>/*`) needs a real Cloudflare zone — a custom
domain, not `*.workers.dev`. Set up the zone per
[`apps/console/docs/domain-setup.md`](apps/console/docs/domain-setup.md), then
replace the `https://your-domain.example` placeholder in each app's
`alchemy.run.ts` (and in `templates/mini-app-starter/alchemy.run.ts`, so future
apps inherit it). Once the origin is your real domain, the next deploy attaches
everything automatically — the console binds the domain as a Custom Domain (the
catch-all; Cloudflare creates the DNS record + TLS cert) and each mini app claims
its `/<slug>/*` route, which takes precedence.

## Secrets & env vars

Every app follows one convention with two env files: `.env` holds **prod** values
(infra creds plus runtime secrets such as `SESSION_PRIVATE_KEY`, read by
`alchemy.(secret.)env` bindings at deploy) and `.env.dev` holds **dev** runtime values
(read via `wrangler dev --env-file .env.dev`, so dev never sees `.env`). Committed
non-secrets are literals in `alchemy.run.ts` for prod (e.g. `ALLOWED_PRODUCTION_ORIGIN`,
which stays unset in dev, and `SESSION_PUBLIC_KEY`, which has a dev-only value in
`wrangler.toml`); infra creds stay in `.env` and are never bound to the Worker. The canonical doc is
[`templates/mini-app-starter/docs/secrets.md`](templates/mini-app-starter/docs/secrets.md);
each app's `docs/secrets.md` applies it to that app.

## Why packages are scoped (and why there's duplication)

Every app descends from the same starter, so a plain copy would ship the *same*
internal package names (`@starter/shared`, `starter-client`, …). A pnpm workspace
requires globally unique names, so each app's packages are scoped to its slug:
`@<workspace>/<slug>`, `@<workspace>/<slug>-client`, and so on.

`templates/mini-app-starter` is deliberately **excluded from the workspace** — it still
carries the generic `@starter/*` names, and installing it would reintroduce the
collision. `new-app` rescopes on copy.

Apps share one piece of runtime code: `packages/auth`, the session verification and
auth middleware, because a security fix there has to reach every app. Everything else
(each app's `shared/` package, hooks, components) is deliberately per-app, so apps stay
independently deployable.

## Documentation

- [`CLAUDE.md`](CLAUDE.md) — agent guide for working in this workspace
- [`apps/console/docs/pocket-id-setup.md`](apps/console/docs/pocket-id-setup.md) — Pocket ID: client, groups, local dev
- [`docs/local-first-auth-spec.md`](docs/local-first-auth-spec.md) — Local First Auth, kept for a planned guest sign-in (not used yet)
- [`docs/mini-app-examples.md`](docs/mini-app-examples.md) — reference mini apps to learn from
- [`docs/port-troubleshooting.md`](docs/port-troubleshooting.md) — freeing stuck dev ports
- [`apps/console/README.md`](apps/console/README.md) — how the host console works
- [`templates/mini-app-starter/UPSTREAM.md`](templates/mini-app-starter/UPSTREAM.md) — where the template came from and how to diff against upstream

## Credits

The mini-app template is vendored from
[antler-browser/mini-app-starter](https://github.com/antler-browser/mini-app-starter)
(see `UPSTREAM.md`), by way of
[console-and-mini-apps-template](https://github.com/antler-browser/console-and-mini-apps-template),
which generalized it into a multi-app workspace with a host console. This repo swaps
that template's Local First Auth sign-in for Pocket ID.
