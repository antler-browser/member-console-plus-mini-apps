# Console And Mini Apps Template — Mini App Host

## Overview

This repo is the **host** for a collection of Console And Mini Apps Template mini apps. It's a single catch-all
Cloudflare Worker that:

- serves a **landing grid** of mini apps at `/` (driven by `client/src/apps.ts`),
- provides an **SPA fallback** for any path not claimed by a child app, and
- **signs members in** for every app on the domain, through
  [Pocket ID](https://pocket-id.org).

Each mini app is an **independent Worker** — scaffolded into `apps/<slug>` in this
workspace with `pnpm new-app <slug>` (or, less commonly, living in an external repo).
This makes it easy to code, deploy and manage each app separately. Each app is bound to
`<domain>/<slug>/*`.

## How it works

**Landing grid.** The cards shown at `/` come from `client/src/apps.ts` (the `apps` array).
Each entry links to `/<slug>/` as a real cross-document navigation, so the request lands on
that child app's Worker. Host-served routes (like Settings) are marked `internal` and use
client-side routing instead. A card lists the `groups` whose members see it; nobody else does.

**Child apps.** Mini apps deploy as their own Workers, each with
its own D1 database and (if needed) Durable Object. They bind a `<domain>/<slug>/*`
route pattern — Worker Routes take precedence over the host's Custom Domain catch-all.
Path-based routes only work on a **Cloudflare zone** (a custom domain), not `*.workers.dev`.
See [`docs/domain-setup.md`](./docs/domain-setup.md) and
[`docs/hosting-a-mini-app.md`](./docs/hosting-a-mini-app.md).

**Sign-in.** The host is the one OpenID Connect client of your Pocket ID instance.
A member signs in once at `/api/auth/login` (a passkey, in Pocket ID) and the host sets
a short-lived signed session cookie for the whole domain. Because every app shares the
origin, the browser sends that cookie to all of them and each verifies it itself — no
app calls the host or Pocket ID per request. The host has no database.

**Members, groups and admins** are managed in Pocket ID's own admin UI, not here. What
someone may do is decided by the Pocket ID groups in their session: `admins` are
operators of the whole site, `<slug>-admins` administer one app. See
[`docs/pocket-id-setup.md`](./docs/pocket-id-setup.md).

## Project Structure

This is a pnpm workspace monorepo with three packages:

| Package | Description |
|---------|-------------|
| `client/` | React landing grid + Settings (account, groups, sign out) |
| `server/` | Hono host Worker: SPA fallback + sign-in routes (`/api/auth/*`) |
| `shared/` | Session verification (the same file ships in every mini app) |

## Getting Started (local dev)

This project uses pnpm. If you don't have it: `brew install pnpm`.

```bash
pnpm install            # Install all workspace dependencies
pnpm dev                # Start the host (worker :8787 + client :5173)
```

No Pocket ID is needed locally: "Sign in" signs you in as a made-up admin. See
"Local development" in [`docs/pocket-id-setup.md`](./docs/pocket-id-setup.md) for
signing in as other members, or against a real local Pocket ID.

## Adding a mini app to the grid

Add its card to `client/src/apps.ts` and redeploy the host — see **"Add it to the
landing grid"** in [`docs/hosting-a-mini-app.md`](./docs/hosting-a-mini-app.md).

## Deployment

The host deploys to Cloudflare with [Alchemy](https://alchemy.run) (config in
`alchemy.run.ts`). Configure a Cloudflare API token (see the
[Alchemy CLI docs](https://alchemy.run/docs/cli/configuration)):

```bash
# pnpm setup-project already created .env with ALCHEMY_STATE_TOKEN, ALCHEMY_PASSWORD
# and SESSION_PRIVATE_KEY — fill in CLOUDFLARE_ACCOUNT_ID and POCKET_ID_CLIENT_SECRET
pnpm alchemy configure       # from this directory (alchemy is a devDep here)
pnpm run deploy:cloudflare   # build + deploy (reads .env; dev reads .env.dev)
```

Before the first deploy, set up Pocket ID and fill in `POCKET_ID_ISSUER` /
`POCKET_ID_CLIENT_ID` in `alchemy.run.ts` — see
[`docs/pocket-id-setup.md`](./docs/pocket-id-setup.md). The deploy refuses to run while
they are placeholders.

`ALCHEMY_STATE_TOKEN` is a self-chosen secret guarding Alchemy's state Worker; one
token per Cloudflare account — reuse an existing one if another Alchemy project
already deployed there (`pnpm setup-project` handles this).

A custom domain / Cloudflare zone is a prerequisite for path-based routing — set that up
first per [`docs/domain-setup.md`](./docs/domain-setup.md). Once `ALLOWED_PRODUCTION_ORIGIN`
in `alchemy.run.ts` is your real domain, deploying binds it as a Custom Domain
automatically (Cloudflare creates the DNS record + TLS cert).

## Documentation

- [CLAUDE.md](./CLAUDE.md) — development guide for Claude Code
- [docs/pocket-id-setup.md](./docs/pocket-id-setup.md) — Pocket ID: client, groups, local dev
- [docs/domain-setup.md](./docs/domain-setup.md) — Cloudflare zone + Custom Domain + routes (prerequisite)
- [docs/hosting-a-mini-app.md](./docs/hosting-a-mini-app.md) — child-app subpath + session contract
- [docs/secrets.md](./docs/secrets.md) — secrets, env vars and the session key
- [../../docs/mini-app-examples.md](../../docs/mini-app-examples.md) — reference mini app implementations
- [../../docs/port-troubleshooting.md](../../docs/port-troubleshooting.md) — freeing port 8787
