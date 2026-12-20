# Upstream

This folder is a vendored copy of the mini-app starter. It is **your** template —
edit it freely; `pnpm new-app <slug>` scaffolds new apps from whatever is here.

It is deliberately **excluded from the pnpm workspace** (see `pnpm-workspace.yaml`):
it still carries the generic `@starter/*` package names, and installing it would
reintroduce the name collision the monorepo exists to fix. The generator rescopes
those names to the workspace scope (root package.json name), `@<workspace>/<slug>-*`,
as it copies.

| | |
|---|---|
| Source | https://github.com/antler-browser/member-console-plus-mini-apps (`templates/mini-app-starter`) |

## Pulling upstream changes

The template is maintained in `antler-browser/member-console-plus-mini-apps`, the repo
this workspace was created from. To fold its improvements into this copy:

```bash
git clone --depth 1 https://github.com/antler-browser/member-console-plus-mini-apps /tmp/upstream
diff -ru templates/mini-app-starter /tmp/upstream/templates/mini-app-starter \
     --exclude=node_modules --exclude=pnpm-lock.yaml
```

Apply what you want by hand.

## History: how it differs from the original starter

The template began as a standalone single-app starter. What was changed to make it
live inside the workspace:

- **Placeholder tokens** — `__SLUG__` (vite `base` + proxy key, Hono `basePath`,
  alchemy routes), `__SLUG_TITLE__` (html title, manifest name), and `__APP_NAME__`
  (Cloudflare resource names) are resolved by `new-app.ts` at scaffold time, which
  fails loudly if any token survives. If you add a file that needs the slug, use a
  token rather than a hardcoded name.
- **Standalone-setup files removed** — `scripts/setup.ts`, the `setup-project`
  npm script, and `docs/project-setup.md` are gone: renaming happens at the
  workspace root, and the old per-app rename would break the `<workspace>-<slug>-…`
  naming convention.
- **Shared docs deduplicated** — `mini-app-examples.md` and
  `port-troubleshooting.md` live once at the workspace root `docs/`; links here
  use `../../docs/…`, which resolves from `apps/<slug>/` after scaffolding.
- **Subpath serving pre-wired** — router `basename`, `BASE_URL`-relative fetches/WS,
  and derived alchemy `routes`, per `apps/console/docs/hosting-a-mini-app.md`.
- **Worker-first asset serving** — `run_worker_first: true` in `alchemy.run.ts` and
  `wrangler.toml`, an `ASSETS: Fetcher` binding in `server/src/types.ts`, and a default
  export in `server/src/index.ts` that proxies non-API paths to `ASSETS` with the
  `/__SLUG__` prefix stripped. Needed because assets are uploaded at dist-root keys but
  requested under the subpath. Only the `/<slug>/*` route is claimed — inbound links
  always use the trailing-slash form `/<slug>/`.
- **Pocket ID sign-in instead of Local First Auth** — the biggest divergence. The
  client's `useLocalFirstAuth` hook, onboarding modal, QR panel, simulator and manifest
  are gone; `client/src/hooks/useSession.tsx` + `client/src/lib/api.ts` replace them.
  The server authenticates with the host console's session cookie
  (`server/src/auth.ts` on top of the workspace's `packages/auth`) instead of JWTs in
  request bodies.
  The `users` table is keyed by `id` + `kind` (no `did`, `socials`, `is_admin` or
  `blocked`), with one fresh migration. `jwt.ts` (the Local First Auth verifier) and its spec doc were removed.

Note: `pnpm setup-project --github-url … --allowed-production-origin …` writes your
fork's values into this copy at setup time (the footer link in
`client/src/components/Footer.tsx` and `ALLOWED_PRODUCTION_ORIGIN` in `alchemy.run.ts`),
so a diff against upstream will show those lines changed — that's expected; keep your
values. Setup is one-time, so later changes to either value are edited here by hand.

Note: existing apps under `apps/` are **not** retroactively updated — they diverge
from the template the moment they're generated, by design.
