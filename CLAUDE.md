# CLAUDE.md — Console And Mini Apps Template workspace

Guidance for Claude Code when working in this repository.

## What this repo is

A pnpm workspace hosting a family of mini apps on one domain, for a group of members
who sign in through Pocket ID (a self-hosted OIDC provider with passkeys and groups):

| Path | Role |
|---|---|
| `apps/console/` | The **host**: catch-all Cloudflare Worker serving the landing grid at `/`, SPA fallback, sign-in for every app (`/api/auth/*`, the one OIDC client of Pocket ID), and the **MCP gateway** (`/mcp`) through which an MCP client reaches every app's actions. No database, no Durable Object. |
| `apps/<slug>/` | Mini apps scaffolded by `pnpm new-app <slug>` — each an independent Worker with its own D1 (+ Durable Object for WebSockets), served under `/<slug>/`. |
| `packages/auth/` | `@<name>/auth`: the **one copy** of session verification (`verifySession`, `hasGroup`, the `Principal` types) and, under `/hono`, the auth middleware (`session()`, `sameOriginOnly()`, `requireMember()`, `requireGroup()`). The console and every app import it; the starter refers to it as `@starter/auth` and `new-app` rescopes it. |
| `templates/mini-app-starter/` | The vendored starter that `new-app` copies. **Excluded from the workspace** (generic `@starter/*` names, plus `__SLUG__`/`__SLUG_TITLE__`/`__APP_NAME__` placeholder tokens resolved at scaffold time). Edit it to change what future apps start from; see its `UPSTREAM.md`. |
| `scripts/` | Root scaffolding: `new-app.ts`, `setup-project.ts`, `lib/workspace.ts`. |
| `docs/` | Shared reference docs: mini-app examples, port troubleshooting. |
| `docker-compose.pocket-id.yml` | A local Pocket ID for exercising the real sign-in flow. |
| `infra/pocket-id/` | Optional: one way to host production Pocket ID — Railway IaC for the service and its volume, plus a Cloudflare proxy Worker for its hostname. See its `README.md`. |

Every app is a package trio (`client` = React 19 + Vite + Tailwind 4, `server` = Hono +
Drizzle + D1, `shared` = the app's own client/server types), deployed independently via Alchemy
(`alchemy.run.ts`; `wrangler.toml` is dev-only).

The workspace name in the root `package.json` is the single source of truth for naming:
package scopes are `@<name>/*`, Cloudflare resources `<name>-…`, display strings its
Title Case. Scripts derive from it — never hardcode the project name.

## Commands

```bash
pnpm install
pnpm build                  # build packages/*, then every app
pnpm typecheck              # tsc -b packages/* and every app
pnpm new-app <slug>         # scaffold a mini app from the template
pnpm setup-project [name] [--allowed-production-origin <url>] [--github-url <url>]
                   [--alchemy-state-token <value>] [--cloudflare-account-id <id>]
                   [--pocket-id-issuer <url>] [--pocket-id-client-id <id>]
                            # one-time project setup: name, session key, optional prod settings
```

Per-app commands run from inside the app's directory (`cd apps/<slug>`):

```bash
pnpm dev                    # worker + vite (console: worker :8787, vite :5173)
pnpm run db:generate-migrations / db:run-migrations / deploy:cloudflare
```

(`pnpm --filter @<workspace>/<slug> run <script>` also works from the root.)

Sign-in is served by the console, so a mini app in dev needs the console running too
(`cd apps/console && pnpm dev` in another terminal). Locally no Pocket ID is needed:
"Sign in" signs you in as a made-up admin, and
`/api/auth/dev-login?name=Ada&groups=family` on the console's origin signs in anyone.

## Project Setup (Claude: Follow These Instructions)

**When to run these steps:** when the user asks to "set up" or "initialize" this
project — it is **one-time**: it refuses to run on a workspace that was already set
up (renamed, or with mini apps under `apps/`), and its error message lists the files
to edit by hand instead.

Run: `pnpm setup-project {kebab-case-name}` (defaults to the repo directory name). It
rewrites the package scope, Cloudflare resource names, and display strings from the
template name to the new one and reinstalls. It always generates the production
session keypair: the private half goes to `apps/console/.env`
(`SESSION_PRIVATE_KEY`, plus an `ALCHEMY_PASSWORD`), the public half into the
`SESSION_PUBLIC_KEY` literal of the console's and the template's `alchemy.run.ts`.
It also ensures `ALCHEMY_STATE_TOKEN` is set in `apps/console/.env` (a self-chosen
secret; one token per Cloudflare account). Interactive runs are prompted; runs from
Claude/CI are non-TTY, so the prompt is skipped — ask the user whether their
Cloudflare account already has a token from another Alchemy project (it must be
reused), then pass it via `--alchemy-state-token <value>`; only generate a fresh one
(`openssl rand -hex 32`) if they don't have one.
Optional flags: `--allowed-production-origin <url>` sets `ALLOWED_PRODUCTION_ORIGIN`
and `--github-url <url>` sets the footer link (`client/src/components/Footer.tsx`) —
both in `apps/console` and in `templates/mini-app-starter`, so apps scaffolded later
by `new-app` inherit the values. `--pocket-id-issuer <url>` and
`--pocket-id-client-id <id>` set the console's Pocket ID literals — ask the user for
them only if they already host Pocket ID; otherwise leave them for the checklist
(`apps/console/docs/pocket-id-setup.md`). Never pass or ask for the client secret:
the user puts `POCKET_ID_CLIENT_SECRET` in `apps/console/.env` themselves. To change either after setup, edit those files
directly (in each existing app and the template). It ends with a checklist of only
what remains manual (e.g. the GitHub template flag). Ordering rule: run it **before**
`pnpm new-app` — scaffolded apps bake in the workspace name (the guard enforces
this).

## Adding a mini app (Claude: Follow These Instructions)

1. `pnpm new-app <slug>` — scaffolds `apps/<slug>` fully wired for `/<slug>/` subpath
   serving (Vite base + proxy, router basename, Hono basePath, Alchemy routes), claims
   ports, wires the root tsconfig, installs, and runs the app's local migrations.
   `cd apps/<slug> && pnpm dev` works immediately.
2. Build the app's features inside `apps/<slug>` (see its own `CLAUDE.md`, copied from
   the template). App data goes through the actions layer (`server/src/actions`): each
   action declares its role and a zod input schema and is mounted as a REST route with
   `route()` behind `requireMember()` from `server/src/auth.ts`.
3. Fill in its card in `apps/console/mini-apps.json` (`new-app` added a row): follow
   "Add it to the landing grid" in `apps/console/docs/hosting-a-mini-app.md` — set
   `groups` to the app's `ALLOWED_GROUPS` — then redeploy the host. The
   registry is server-only: the console is members-only and `GET /api/my-apps` sends
   each member just the apps they may see. Deploy the app **before** the console: every
   row also binds the app's Worker for the MCP gateway.

## MCP in one paragraph

The console serves one MCP endpoint, `/mcp`, for the whole site, so a member connects
their chat app or coding agent once, not once per app. It owns no tools: each app lists
the actions the caller may run at `GET /<slug>/api/actions` and runs one at
`POST /<slug>/api/actions/:name` (both built from the app's `actions` registry), and
the gateway exposes them as tools named `<slug>_<action>`. It reaches apps through
service bindings (`APP_<SLUG>`; one per row of `apps/console/mini-apps.json`, kept by
`new-app`) and forwards each call with a one-minute session minted for the member, so
the app authorizes it exactly like a browser request. MCP clients sign in at Pocket ID
directly (it is the OAuth authorization server); the console only verifies the access
token and that it was issued for `<origin>/mcp`. Details: `apps/console/CLAUDE.md`
("MCP gateway") and `apps/console/docs/pocket-id-setup.md` §5.

## Auth in one paragraph

Members, groups and admins live in **Pocket ID**, which the user hosts separately (it
cannot run on Workers). The console is its only OIDC client: a member signs in once at
`/api/auth/login` and the console sets a 15-minute session cookie at `Path=/` — an
EdDSA JWT signed with a private key only the console holds — plus a refresh token
scoped to `/api/auth`. Every app is on the same origin, so it receives the cookie and
verifies it itself with the public key (`verifySession` in `packages/auth`).
Permissions are Pocket ID group names in the session: `admins` (site operators),
`<slug>-admins` (one app's admins), and an app's `ALLOWED_GROUPS` (the exhaustive list
of groups that may use it — admins included only if listed). There is
no admin flag in any database, and identity is the Pocket ID subject, never an email.
Because auth is a cookie, every API is same-origin only (`sameOriginOnly()`, no CORS).
Details: `apps/console/CLAUDE.md` ("How sign-in works").

Identity is typed as `Principal = member | guest`. Only members exist today; `guest`
is a reserved seam for letting strangers in later — nothing verifies or mints a guest
session. Don't wire it up unless asked.

## Env files: `.env` = prod, `.env.dev` = dev

Each app (and the template) has two gitignored env files, each with a committed
`*.example`. **`.env`** holds deploy creds + prod runtime secrets and is read only by the
deploy (`tsx --env-file-if-exists=.env alchemy.run.ts`). **`.env.dev`** holds dev runtime
values only and is read by `pnpm dev` / `dev:server` (`wrangler dev --env-file .env.dev`)
and `db:run-migrations`; `--env-file` stops wrangler from ever reading `.env`. A key has
the same name in both files (e.g. a local Pocket ID client is `POCKET_ID_CLIENT_ID` /
`POCKET_ID_CLIENT_SECRET` in `apps/console/.env.dev`). `setup-project` creates the
console's `.env.dev` and `new-app` creates each app's. Never put deploy creds in
`.env.dev`, and never run a bare `wrangler dev` (it falls back to `.env`). Details:
`apps/console/docs/secrets.md`.

## More docs

- `apps/console/CLAUDE.md` — the host console's architecture and sign-in flow
- `apps/console/docs/pocket-id-setup.md` — Pocket ID client, groups, local dev
- `templates/mini-app-starter/CLAUDE.md` — what scaffolded apps look like inside
- `docs/mini-app-examples.md` — reference mini apps to learn patterns from
- `apps/console/docs/` — host-specific: domain setup, hosting contract, secrets
