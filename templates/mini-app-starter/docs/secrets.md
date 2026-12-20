# Secrets & environment variables

How this app manages configuration in local dev and production. Every value falls into
one of three buckets — put it in the right bucket and everything else follows.

## The three buckets

The sorting rule: **does the Worker read it at runtime, and is it a secret?**

| Bucket | Examples | Local dev source | Prod source | Committed? |
|---|---|---|---|---|
| **Infra/deploy creds** | `ALCHEMY_STATE_TOKEN`, `ALCHEMY_PASSWORD`, `ALCHEMY_STAGE`, `CLOUDFLARE_ACCOUNT_ID` | n/a (never reach the app runtime) | `.env`, read by the deploy (`tsx --env-file-if-exists=.env alchemy.run.ts`) | No — `.env` is gitignored |
| **Runtime values from env files** (secrets AND non-secrets the Worker reads, e.g. an API key, an account id, a bucket name) | `MY_SECRET`, `R2_ACCOUNT_ID` | `.env.dev`, injected into `c.env` via `[secrets] required` in wrangler.toml (`wrangler dev --env-file .env.dev`) | binding in alchemy.run.ts, seeded from `.env` at deploy: `alchemy.secret.env.X` for secrets, `alchemy.env.X` for non-secrets — both throw if the var is unset | No — both files are gitignored |
| **Committed non-secrets** | `ALLOWED_PRODUCTION_ORIGIN`, `SESSION_PUBLIC_KEY`, `ADMIN_GROUP`, `REQUIRED_GROUP` | committed literal in wrangler.toml `[vars]` if dev needs one (`ALLOWED_PRODUCTION_ORIGIN` is deliberately unset in dev; `SESSION_PUBLIC_KEY` there is the dev-only key matching the console's dev keypair) | committed literal in alchemy.run.ts | Yes — both files |

`ALCHEMY_STATE_TOKEN` is a secret you invent yourself (not fetched from any service):
it guards the small state Worker Alchemy deploys to your Cloudflare account. **One
token per account** — every Alchemy project deploying there must use the same value,
so reuse an existing one rather than generating a second.

`.env` holds **prod values only** — the deploy loads it, so anything in it can reach
production. Dev values live in `.env.dev`, which only `wrangler dev` reads. A runtime
value can therefore differ between dev and prod (e.g. a sandbox API key in dev) without
any swapping: same key name, one value per file. Committed non-secrets never route
through `.env` at all: they are literals in alchemy.run.ts.

## Two env files: `.env` (prod) and `.env.dev` (dev)

Both are gitignored; each has a committed `*.example` to copy (inside the console
workspace, `pnpm new-app` seeds `.env` from `apps/console/.env`'s deploy creds and
creates `.env.dev` from its example).

| File | Consumer | When | Holds |
|---|---|---|---|
| `.env` | the deploy (`tsx --env-file-if-exists=.env alchemy.run.ts`) | deploy time | infra creds + **prod** runtime values (to seed Worker bindings) |
| `.env.dev` | `wrangler dev --env-file .env.dev` (`pnpm dev`, `pnpm dev:server`) and `pnpm db:run-migrations` | local runtime | **dev** runtime values only — never deploy creds |

`--env-file` replaces wrangler's default list (`.env`, `.env.local`, and `.dev.vars`),
so dev never sees `.env`. The `[secrets]` gate in `wrangler.toml` still applies once
uncommented: only listed keys are injected into `c.env` (as strings). A missing key
logs `Missing required secrets: ...` — dev stays runnable. A missing `.env.dev` file,
though, stops wrangler (`.env.dev: not found`), so `predev` / `predev:server` create it
from `.env.dev.example` on first run (`scripts/ensure-env-dev.ts`).

Gotchas (wrangler ≥ 4.77):

- Always start dev through the package scripts (or pass `--env-file .env.dev`
  yourself). A bare `wrangler dev` falls back to reading `.env` — your prod values.
- With a `[secrets]` block present, wrangler also merges in your **shell environment**
  (shell wins over `.env.dev`), and a shell/`.env.dev` key that collides with a
  `[vars]` name overrides the committed dev var. Don't export app var names in your
  shell.

## Adding a new secret

1. Add `MY_SECRET=` to `.env` + `.env.example` (prod value) and to `.env.dev` +
   `.env.dev.example` (dev value).
2. Add it to `[secrets] required` in `wrangler.toml` (local dev; uncomment the block
   for your first secret).
3. Bind it in `alchemy.run.ts`: `MY_SECRET: alchemy.secret.env.MY_SECRET` — this
   throws at deploy time if the var is missing from `.env`, so a deploy fails loud
   instead of shipping without it. In prod it becomes a Worker secret (`secret_text`).
4. Add `MY_SECRET?: string` to the `Env` interface in `server/src/types.ts`.

A runtime **non-secret** (account id, bucket name) follows the exact same four
steps, except step 3 uses `alchemy.env.MY_VALUE` — same fail-loud behavior, but bound
as a plain var instead of a secret.

The first secret also requires `ALCHEMY_PASSWORD` in `.env` (and the `password:`
option in `alchemy.run.ts`, already wired): Alchemy encrypts secret values with it
before persisting them to the state store. A deploy with any secret **aborts** if it
is unset (`Cannot serialize secret without password`). Keep it **stable across
deploys** — changing it leaves Alchemy unable to decrypt previously-stored secrets.

## Deploy safety

- `.env` sets `ALCHEMY_STAGE=prod`, so `pnpm deploy:cloudflare` from your machine
  targets **production**.
- `pnpm run preflight:cloudflare` (`alchemy.run.ts --read`) is a read-only preflight:
  it executes `alchemy.run.ts` without touching infra, so it verifies `.env` has every
  required value (each `alchemy.secret.env.X` throws on a gap) before you deploy for
  real.
- Rotating a prod secret: update it in `.env`, redeploy. Verify in the Cloudflare
  dashboard → your Worker → Settings → Variables and Secrets.
- In CI there is no `.env`; set the same variables as CI environment variables —
  both the deploy and `alchemy.secret.env` read `process.env` either way.
