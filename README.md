# Console And Mini Apps Template

A starter template for hosting a family of mini apps for a group of people on one
domain: a **host console** (landing grid + sign-in) plus as many **mini apps** as you
scaffold. Each one is an independent Cloudflare Worker, and they all live in one pnpm
workspace.

Members sign in once with a passkey through [Pocket ID](https://pocket-id.org), a small
sign-in service you host yourself, and are signed in to every app. Human admins manage
members and **groups** in Pocket ID; the apps decide what someone may do from their
groups. Members can also connect an MCP client (a chat app or a coding agent) **once**,
at the console's `/mcp` endpoint, and use every app's actions from there.

Built with React 19, Vite 7, Tailwind 4 (client) · Hono, Drizzle, Cloudflare D1 +
Durable Objects (server) · [Alchemy](https://alchemy.run) (deploys) ·
Pocket ID over OpenID Connect (sign-in).

Pocket ID is the one piece that does **not** run on Cloudflare: it needs a container
or VM of its own. See
[`apps/console/docs/pocket-id-setup.md`](apps/console/docs/pocket-id-setup.md).

```
apps/
  console/            Host worker: landing grid at /, sign-in for every app, MCP gateway at /mcp
  <slug>/             Mini apps you scaffold, each served under /<slug>/
packages/
  auth/               Session verification + auth middleware, shared by every app
templates/
  mini-app-starter/   The starter new apps are generated from. Yours to edit.
scripts/
  new-app.ts          pnpm new-app <slug>       (scaffold a mini app)
  setup-project.ts    pnpm setup-project [name] (one-time setup)
docs/                 Shared reference docs (examples, troubleshooting)
docker-compose.pocket-id.yml   A local Pocket ID, for trying the real sign-in flow
infra/pocket-id/      Optional: host production Pocket ID on Railway behind Cloudflare
```

Each app is a self-contained trio of packages (`client` / `server` / `shared`) with its
own `wrangler.toml` (dev only) and `alchemy.run.ts` (deploy), so **apps deploy
independently**. The monorepo changes how they're developed, not how they ship.

## How it works

- **One domain, many Workers.** The console is the catch-all for the domain (a Custom
  Domain); each mini app claims `<domain>/<slug>/*` with a Worker Route, which takes
  precedence.
- **One sign-in.** The console is Pocket ID's only OIDC client. After sign-in it sets a
  15-minute session cookie at `Path=/`, an EdDSA JWT signed with a private key only the
  console holds. Every app is on the same origin, so it receives the cookie and verifies
  it with the public key (`packages/auth`). Because auth is a cookie, every API is
  same-origin only.
- **Permissions are Pocket ID groups.** `admins` runs the site, `<slug>-admins` runs one
  app, and an app's `ALLOWED_GROUPS` lists every group that may use it at all (admins
  included only if listed). No database
  has an admin flag; identity is the Pocket ID subject, never an email.
- **One MCP endpoint for every app.** Each app declares its *actions* (a role plus a zod
  input schema) and serves them at `GET /<slug>/api/actions` and
  `POST /<slug>/api/actions/:name`. The console's gateway reaches each app through a
  service binding and offers its actions as tools named `<slug>_<action>`, calling them
  as the member with a one-minute session. MCP clients sign in at Pocket ID directly
  (setup: [`pocket-id-setup.md`](apps/console/docs/pocket-id-setup.md) §5).

The details are in [`apps/console/CLAUDE.md`](apps/console/CLAUDE.md) ("How sign-in
works", "MCP gateway").

## Use this template

Requires Node >= 22 (`.nvmrc`) and pnpm 10.

1. Click **Use this template** on GitHub (or fork), then clone your copy.
2. Install and run the setup wizard:

   ```bash
   pnpm install
   pnpm setup-project
   ```

   From a terminal it asks for the project name, `ALCHEMY_STATE_TOKEN` (press Enter to
   generate one), `CLOUDFLARE_ACCOUNT_ID`, the production origin, your fork's GitHub
   URL, and your Pocket ID address and client ID. Only the name is required. It then:

   - rewrites the package scope (`@my-space/*`), Cloudflare resource names
     (`my-space-dev`) and display strings ("Welcome to My Space");
   - writes the deploy creds to `apps/console/.env`;
   - generates the production session keypair: the private half goes in that `.env`,
     the public half in the console's and the template's `alchemy.run.ts`;
   - prints a checklist of whatever is left.

   Each question has a flag (`--alchemy-state-token`, `--cloudflare-account-id`,
   `--allowed-production-origin`, `--github-url`, `--pocket-id-issuer`,
   `--pocket-id-client-id`), and passing one skips the question. Non-interactive runs
   (CI, Claude Code) never prompt; anything unset ends up on the checklist.

   ```bash
   pnpm setup-project my-space \
     --allowed-production-origin https://my.domain \
     --github-url https://github.com/you/your-fork
   ```

   Setup runs once. The name defaults to the repo directory, and re-running it on a
   project that's already set up fails with a message listing the files to edit by hand.
   Run it **before** scaffolding any apps, because `new-app` bakes the workspace name
   into everything it generates.
3. Run the host console:

   ```bash
   cd apps/console
   pnpm dev             # worker :8787, vite :5173
   ```

   You don't need Pocket ID locally. "Sign in" signs you in as a made-up admin, and
   `/api/auth/dev-login?name=Ada&groups=family` signs you in as anyone you like. To try
   the real flow, run the local Pocket ID in `docker-compose.pocket-id.yml` (see "Local
   Pocket ID" in [`pocket-id-setup.md`](apps/console/docs/pocket-id-setup.md)).

## Everyday commands

| Command | What it does |
|---|---|
| `cd apps/<app> && pnpm dev` | Run an app (console is worker :8787, vite :5173) |
| `pnpm build` | Build every package and app (from the root) |
| `pnpm typecheck` | Typecheck every package and app (from the root) |
| `pnpm new-app <slug>` | Scaffold a new mini app |
| `pnpm setup-project [name] [flags]` | One-time project setup (flags: see [Use this template](#use-this-template)) |

Each app claims its own worker + vite port pair: the console has 8787/5173, the next app
gets 8788/5174, and so on. Run app-specific scripts from the app's directory, e.g.
`cd apps/check-in && pnpm run db:generate-migrations`.

Sign-in is served by the console, so keep `cd apps/console && pnpm dev` running in
another terminal while you work on a mini app.

## Adding a mini app

```bash
pnpm new-app check-in
```

This copies `templates/mini-app-starter` into `apps/check-in`, then:

- rescopes its packages to `@<workspace>/check-in-*` and names its Cloudflare resources
  `<workspace>-check-in-mini-app`;
- claims a free port pair and wires the `/check-in/` subpath (Vite base + proxy, router
  basename, Hono basePath, Alchemy routes);
- registers the app with the console: a row in `apps/console/mini-apps.json` (its
  landing-grid card and MCP gateway binding) plus a dev service binding;
- adds the root tsconfig reference, installs, and runs the app's local D1 migrations.

`cd apps/check-in && pnpm dev` works immediately.

The new app already trusts the console's session: `c.var.principal` in its routes is
the signed-in member, with their Pocket ID groups. Members of `<slug>-admins` (or the
site-wide `admins`) administer it, and `ALLOWED_GROUPS` lists every group that may use
it — it starts as `admins` only. Build features through its actions layer (`server/src/actions`): each action
declares its role and input schema, and becomes both a REST route for the app's own UI
and an MCP tool. See the app's own `CLAUDE.md`.

The one manual step is **filling in the app's card** in `apps/console/mini-apps.json`
(description, icon, and `groups` matching the app's `ALLOWED_GROUPS`): follow "Add it to the
landing grid" in
[`apps/console/docs/hosting-a-mini-app.md`](apps/console/docs/hosting-a-mini-app.md).
Then deploy the app **before** redeploying the console, because the console binds every
app listed in `mini-apps.json` and its deploy fails if one doesn't exist yet.

## Deployment

Apps deploy independently to Cloudflare's free tier:

```bash
cd apps/console
# setup-project wrote ALCHEMY_STATE_TOKEN, the session key (and CLOUDFLARE_ACCOUNT_ID,
# if you gave one) to .env, and new-app copies the deploy creds into each app it
# scaffolds. Missing something? See .env.example's comments.
pnpm exec alchemy configure        # once: Cloudflare API token

pnpm run preflight:cloudflare      # optional: read-only check, fails on missing secrets
pnpm run deploy:cloudflare         # per app: build + deploy
```

**Order:** deploy the console once on its own. After that, each time you add an app,
deploy the app first and then redeploy the console, so the console's gateway can bind it.

**Pocket ID first.** Before the console's first deploy, host Pocket ID and create an
OIDC client for the site. Set `POCKET_ID_ISSUER` / `POCKET_ID_CLIENT_ID` in
`apps/console/alchemy.run.ts` and `POCKET_ID_CLIENT_SECRET` in `apps/console/.env`.
[`pocket-id-setup.md`](apps/console/docs/pocket-id-setup.md) walks through it, and
[`infra/pocket-id`](infra/pocket-id/README.md) is a ready-made way to host it (Railway
behind a Cloudflare Worker).

**`ALCHEMY_STATE_TOKEN`** is a secret you invent yourself; nothing issues it. It guards
the small state Worker that Alchemy deploys to your Cloudflare account. Use one token
per account: if you already deployed another Alchemy project there, reuse its token.
The wizard asks for it and generates one only if you press Enter. A non-interactive run
without the flag leaves it on the checklist.

**A real domain.** Path-based routing (`<domain>/<slug>/*`) needs a real Cloudflare zone
(a custom domain), not `*.workers.dev`. Set up the zone per
[`domain-setup.md`](apps/console/docs/domain-setup.md), then replace the
`https://your-domain.example` placeholder in each app's `alchemy.run.ts`, and in
`templates/mini-app-starter/alchemy.run.ts` so future apps inherit it. On the next
deploy the console binds the domain as a Custom Domain (Cloudflare creates the DNS
record and TLS cert), and each mini app claims its `/<slug>/*` route.

## Secrets & env vars

Every app has two gitignored env files, each with a committed `*.example`:

- **`.env` holds prod values**: deploy creds plus runtime secrets such as
  `SESSION_PRIVATE_KEY`. Only the deploy reads it
  (`tsx --env-file-if-exists=.env alchemy.run.ts`).
- **`.env.dev` holds dev values**, read by `pnpm dev` through
  `wrangler dev --env-file .env.dev`, so dev never sees `.env`. Never run a bare
  `wrangler dev`, because it falls back to `.env`.

Committed non-secrets for prod (e.g. `ALLOWED_PRODUCTION_ORIGIN`, `SESSION_PUBLIC_KEY`)
are literals in `alchemy.run.ts`, and deploy creds are never bound to a Worker. The
convention is written up in
[`templates/mini-app-starter/docs/secrets.md`](templates/mini-app-starter/docs/secrets.md);
[`apps/console/docs/secrets.md`](apps/console/docs/secrets.md) applies it to the console,
including rotating the session key, and each app's `docs/secrets.md` does the same for
that app.

## Why packages are scoped (and why there's duplication)

Every app descends from the same starter, so a plain copy would ship the *same*
internal package names (`@starter/shared`, `starter-client`, …). A pnpm workspace
requires globally unique names, so each app's packages are scoped to its slug:
`@<workspace>/<slug>`, `@<workspace>/<slug>-client`, and so on.

`templates/mini-app-starter` is deliberately **excluded from the workspace**. It still
carries the generic `@starter/*` names, and installing it would reintroduce the
collision. `new-app` rescopes on copy.

Apps share one piece of runtime code: `packages/auth`, the session verification and
auth middleware, because a security fix there has to reach every app. Everything else
(each app's `shared/` package, hooks, components) is deliberately per-app, so apps stay
independently deployable.

## Documentation

Setting up
- [`apps/console/docs/pocket-id-setup.md`](apps/console/docs/pocket-id-setup.md): Pocket ID client, groups, MCP sign-in, local dev
- [`apps/console/docs/domain-setup.md`](apps/console/docs/domain-setup.md): Cloudflare zone and Custom Domain, the prerequisite for path-based hosting
- [`apps/console/docs/secrets.md`](apps/console/docs/secrets.md): the console's env vars and secrets, and rotating the session key

Building apps
- [`apps/console/docs/hosting-a-mini-app.md`](apps/console/docs/hosting-a-mini-app.md): the subpath and session contract, actions, adding an app to the grid
- [`docs/mini-app-examples.md`](docs/mini-app-examples.md): reference mini apps to learn from
- [`templates/mini-app-starter/UPSTREAM.md`](templates/mini-app-starter/UPSTREAM.md): where the template came from and how to diff against upstream

Reference
- [`CLAUDE.md`](CLAUDE.md): agent guide for working in this workspace
- [`apps/console/README.md`](apps/console/README.md) and [`apps/console/CLAUDE.md`](apps/console/CLAUDE.md): how the host console works, including sign-in and the MCP gateway
- [`docs/port-troubleshooting.md`](docs/port-troubleshooting.md): freeing stuck dev ports

## Credits

Built from
[member-console-plus-mini-apps](https://github.com/antler-browser/member-console-plus-mini-apps),
a multi-app workspace with a host console and Pocket ID sign-in.
