# Secrets & environment variables

How the host manages configuration in local dev and production. The canonical write-up
of the convention lives in `templates/mini-app-starter/docs/secrets.md`; this file
applies it to this app.

| Bucket | Here | Local dev source | Prod source |
|---|---|---|---|
| **Infra/deploy creds** | `ALCHEMY_STATE_TOKEN`, `ALCHEMY_STAGE`, `CLOUDFLARE_ACCOUNT_ID`, `ALCHEMY_PASSWORD` | n/a (never reach the app runtime) | `.env`, read by the deploy (`tsx --env-file-if-exists=.env alchemy.run.ts`) |
| **Runtime secrets** | `SESSION_PRIVATE_KEY`, `POCKET_ID_CLIENT_SECRET` | the committed dev-only `SESSION_PRIVATE_KEY` in `wrangler.toml` `[vars]`; no client secret unless you use a local Pocket ID (`POCKET_ID_CLIENT_ID` / `POCKET_ID_CLIENT_SECRET` in `.env.dev`) | `.env`, bound as Worker secrets by `alchemy.secret.env` |
| **Non-secret vars** | `ALLOWED_PRODUCTION_ORIGIN`, `SESSION_PUBLIC_KEY`, `POCKET_ID_ISSUER`, `POCKET_ID_CLIENT_ID`, `ADMIN_GROUP` | `wrangler.toml` `[vars]` (the origin is unset in dev); a key in `.env.dev` overrides a var | committed literals in `alchemy.run.ts` — **never via `.env`** (the deploy loads `.env`; a localhost value would ship to prod) |

Two gitignored env files, each with a committed `*.example`: **`.env` holds prod only**
(deploy creds + prod runtime secrets; the deploy reads it) and **`.env.dev` holds dev
values only** (`pnpm dev` / `dev:server` read it via `wrangler dev --env-file .env.dev`,
which stops wrangler from reading `.env` at all). Dev and prod therefore use the same
key names with one value per file, and never share a session key or a Pocket ID client.
Start dev through the package scripts — a bare `wrangler dev` would fall back to `.env`.

`pnpm setup-project` creates `.env` and `.env.dev` from their examples, and fills in
`.env`:

- `ALCHEMY_STATE_TOKEN` — a secret you invent yourself, guarding Alchemy's state Worker
  on your Cloudflare account. One token per account: if another Alchemy project already
  deployed there, reuse its token.
- `SESSION_PRIVATE_KEY` — the private half of the session keypair (below).
- `ALCHEMY_PASSWORD` — encrypts the runtime secrets in Alchemy state. Keep it stable
  across deploys.

Fill in `CLOUDFLARE_ACCOUNT_ID` and `POCKET_ID_CLIENT_SECRET` yourself. `.env` sets
`ALCHEMY_STAGE=prod`, so `pnpm deploy:cloudflare` from your machine targets
**production**. `pnpm run preflight:cloudflare` (`alchemy.run.ts --read`) is a
read-only preflight that executes `alchemy.run.ts` without touching infra (and fails
loud on any missing secret or placeholder).

## The session key

The console signs each member's session cookie with an Ed25519 private key; every app
verifies it with the matching public key. Both are stored as the bare base64url halves
of a JWK.

- The production `SESSION_PRIVATE_KEY` lives **only** in this app's `.env` / Worker secrets. Anyone
  holding it can sign in as any member, in any group, on every app.
- `SESSION_PUBLIC_KEY` is not secret. It is a committed literal in every app's
  `alchemy.run.ts` and in `templates/mini-app-starter/alchemy.run.ts`.
- `wrangler.toml` carries a separate, committed **dev-only** pair (`SESSION_PUBLIC_KEY`
  / `SESSION_PRIVATE_KEY` in `[vars]`) so `pnpm dev` works with no setup. Production never reads `wrangler.toml`, and the deploy refuses to run
  while `SESSION_PUBLIC_KEY` in `alchemy.run.ts` is a placeholder.

### Rotating the session key

Do this if the private key may have leaked. Everyone is signed out once (their next
refresh signs them back in silently).

```bash
node -e "const j=require('crypto').generateKeyPairSync('ed25519').privateKey.export({format:'jwk'});console.log('public ',j.x);console.log('private',j.d)"
```

1. Set `SESSION_PRIVATE_KEY` in `apps/console/.env` to the private value.
2. Set the `SESSION_PUBLIC_KEY` literal to the public value in **every**
   `apps/*/alchemy.run.ts` and in `templates/mini-app-starter/alchemy.run.ts`.
3. Redeploy the console and every app. Until an app is redeployed it rejects the new
   sessions, so deploy them together.

## Adding a secret later

Follow the pattern in the canonical doc: add it to `.env` + `.env.example` (prod value)
and `.env.dev` + `.env.dev.example` (dev value), bind it as
`alchemy.secret.env.MY_SECRET` in `alchemy.run.ts` (prod; fails loud if unset), and
type it as `MY_SECRET?: string` in `server/src/types.ts`. The console has no
`[secrets]` block in `wrangler.toml`, so every key in `.env.dev` reaches the Worker in
dev — keep only dev runtime values there.
