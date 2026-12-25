# CLAUDE.md — Host Console

Guidance for Claude Code when working on `apps/console`, the multi-app **host**.

## Project Overview

This app is the catch-all Cloudflare Worker for the whole domain. It serves a **landing
grid** of mini apps at `/`, an SPA fallback for unclaimed paths,
the **sign-in routes** (`/api/auth/*`) for every app on the domain, and the **MCP
gateway** (`/mcp`) that exposes every app's actions to MCP clients. Each mini app is
an independent Worker bound to `<domain>/<slug>/*` — Worker Routes take precedence over
the host's Custom Domain, so child apps override this catch-all for their own paths. The
bare `/<slug>` path is not claimed; inbound links always use the trailing-slash form
`/<slug>/`.

**The console is members-only, and no app list ships to the client.** Every route
renders behind `client/src/components/RequireMember.tsx`: a signed-out visitor sees only
a sign-in screen. The registry is `mini-apps.json`, read only by the server;
`GET /api/my-apps` sends each member just the cards they may see (rule under
"Authorization"), so nobody learns about an app they can't open.

The host has **no database, no Durable Object and no WebSockets**. Members, groups and
admins live in Pocket ID; the host only brokers sign-in. Its only bindings to other
Workers are the service bindings the MCP gateway uses to call the mini apps.

See [`docs/pocket-id-setup.md`](./docs/pocket-id-setup.md) (Pocket ID client, groups,
local dev), [`docs/domain-setup.md`](./docs/domain-setup.md) (zone + Custom Domain +
routes prerequisite) and [`docs/hosting-a-mini-app.md`](./docs/hosting-a-mini-app.md)
(child-app subpath + session contract).

## Key Files

### Client (`client/`)

- `src/components/RequireMember.tsx` — **the members-only gate** wrapping every route
  (mounted in `src/app.tsx`): sign-in screen when signed out, then loads
  `GET /api/my-apps` and exposes it via `useAccess()`
- `src/lib/appCards.ts` — card shapes: `settingsCard`, `cardForApp()` (from an
  `AppSummary`), the accent-key → Tailwind gradient map; `internal: true` cards
  (Settings) use client-side routing, the rest are real cross-document links to `/<slug>/`
- `src/lib/session.tsx` — `SessionProvider` + `useSession()`: `user`, `isAdmin`,
  `pocketIdUrl`, `signIn()`, `signOut()`
- `src/routes/home.tsx` — landing grid from `useAccess().apps`, "no apps" state
- `src/routes/settings.tsx` — the member's account (name, email, groups), "Manage
  members" link for admins, sign out

### Server (`server/`)

- `src/index.ts` — Hono app: same-origin check, session middleware, mounts the auth
  routes, `GET /api/my-apps`
- `src/apps.ts` — the registry: reads and checks `../mini-apps.json`, `listApps()`,
  `visibleApps(principal)`
- `src/auth-routes.ts` — the OIDC flow with Pocket ID and the cookies (table below)
- `src/oidc.ts` — Pocket ID configuration, discovery, and claims → member; shared by
  the sign-in routes and the MCP bearer check
- `src/mcp.ts` — the MCP gateway: lists and calls the mini apps' actions as tools
- `src/mcp-auth.ts` — who is calling `/mcp`: verifies the Pocket ID access token and
  serves the sign-in metadata
- `src/session.ts` — `signSession()`: mints the session token (console only)
- `src/auth.ts` — re-exports `session()`, `requireMember()`, `requireGroup()`,
  `sameOriginOnly()` from `packages/auth`, plus `adminGroup()`
- `src/types.ts` — `Env`

### Shared (`shared/`)

- `src/index.ts` — types the console's client and server both use: `AppEntry` (registry
  row), `AppSummary` (wire type, no `groups`), `MyAppsResponse`, `APP_ACCENTS`.
  **Deliberately no registry**: this package is bundled into the client

### Registry (`mini-apps.json`)

One row per mini app: `{ slug, name, description, icon, accent, groups }` (`accent` is
`slate | rose | emerald | sky | amber | violet`). Server-only — it gives the grid its
cards (`server/src/apps.ts`) and the MCP gateway its bindings (`alchemy.run.ts`).
`pnpm new-app` appends a row with placeholder card fields.

### Workspace auth package (`packages/auth/` at the repo root)

Shared with every mini app, so a change there changes all of them.

- `src/session.ts` — `verifySession`, `hasGroup`, the `Principal` type, cookie name,
  `SessionKeyError` (an unusable `SESSION_PUBLIC_KEY` answers 500, never "signed out")
- `src/hono.ts` — the middleware, imported as `…/auth/hono`

## Development Commands

```bash
pnpm dev              # from apps/console: worker :8787 + vite :5173
pnpm build            # build packages/auth, shared, then client
```

Local sign-in needs no Pocket ID — see "Local development" in
[`docs/pocket-id-setup.md`](./docs/pocket-id-setup.md).

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api` | Health check |
| `GET` | `/api/auth/me` | `{ user, isAdmin, pocketIdUrl }`; `user: null` when signed out (never errors) |
| `GET` | `/api/my-apps` | `{ apps: AppSummary[] }` — the registry rows this member may see, without `groups`. 401 signed out |
| `GET` | `/api/auth/login?returnTo=` | Redirect to Pocket ID (or to dev-login in local dev with no client configured) |
| `GET` | `/api/auth/callback` | Pocket ID redirects back here; sets the cookies, redirects to `returnTo` |
| `POST` | `/api/auth/refresh` | Re-mint the session from the refresh token; 401 = sign in again |
| `POST` | `/api/auth/logout` | Clear this site's cookies |
| `GET` | `/api/auth/dev-login` | **Local dev only** (`DEV_FAKE_LOGIN`): `?name=&groups=a,b&ttl=&returnTo=` |
| `GET` | `/api/auth/dev-token` | **Local dev only**: the same made-up member as `{ token }`, accepted by `/mcp` as a bearer token |
| `POST` | `/mcp` | The MCP gateway (streamable HTTP, stateless). Bearer token only |
| `GET` | `/.well-known/oauth-protected-resource/mcp` | Tells MCP clients to sign in at Pocket ID (RFC 9728). Public |

## Gate states

`client/src/components/RequireMember.tsx`:

| State | Condition | Screen |
|---|---|---|
| Resolving | session or `/api/my-apps` pending | "Loading…" |
| Signed out | no session (also: anyone Pocket ID turned away at sign-in) | sign-in screen, no app info |
| Error | `/api/my-apps` failed (after one refresh on 401) | message + "Try again" / "Sign in again" |
| Member | signed in | routes render; Home reads `useAccess().apps` (empty → "No apps for you yet") |

## How sign-in works

1. `login` stores `state`, `nonce` and the PKCE verifier in a 10-minute cookie and
   redirects to Pocket ID (authorization code + PKCE, scopes
   `openid profile email groups offline_access`).
2. `callback` exchanges the code, validates the ID token, and sets two cookies:
   - **session** — `__Host-session`, `Path=/`, 15 minutes. An EdDSA JWT (`typ:
     session+jwt`) signed with `SESSION_PRIVATE_KEY`, carrying `sub`, `name`, `email`,
     `picture`, `groups`. Every app verifies it with `SESSION_PUBLIC_KEY`.
   - **refresh** — `__Secure-refresh`, `Path=/api/auth`, 30 days. Pocket ID's refresh
     token; only these routes ever receive it.
3. When the session expires, clients `POST /api/auth/refresh`: the host trades the
   refresh token for fresh claims and re-mints the session. That is how a group change
   in Pocket ID reaches the apps, and why it takes up to 15 minutes.

Over plain HTTP (local dev) the cookies are named `session` / `refresh` without the
prefixes.

**Rules to keep:**

- The API is same-origin only: no CORS middleware, and `sameOriginOnly()` rejects any
  non-GET request whose `Origin` isn't ours. Scripts must send an `Origin` header.
- `returnTo` is only ever a path on our origin (`safeReturnTo`); in local dev an
  absolute `http://localhost:*` URL is also allowed, because each mini app has its own
  port.
- Only the console holds the private key. Never bind `SESSION_PRIVATE_KEY` to a mini app.
- Identity is the Pocket ID subject (`user.id`), never the email or name.

## MCP gateway

`/mcp` lets an MCP client (a chat app, a coding agent) use every mini app as the
signed-in member, through one connection.

**Tools come from the apps.** The gateway asks each bound app for its action manifest
(`GET /<slug>/api/actions`, which lists only what this member may run) and offers each
action as a tool named `<slug>_<action>`; calling one is
`POST /<slug>/api/actions/<action>` with the arguments as the body. Nothing about an
app's actions is stored or cached in the console, so an app's new action appears as
soon as that app is deployed. An app that is down, or that the member isn't allowed
into, just contributes no tools.

**Reaching the apps.** A Worker can't fetch another Worker's route on its own domain,
so the console has a service binding per app: `APP_<SLUG>` (`APP_CHECK_IN` for
`check-in`). `mini-apps.json` lists the slugs; `alchemy.run.ts` turns them into
bindings to `<workspace>-<slug>-mini-app-<stage>`, and `wrangler.toml` has the matching
`[[services]]` entries for dev. `pnpm new-app` maintains all three. The gateway finds
the bindings by their `APP_` prefix.

**Acting as the member.** For each MCP request the gateway mints a 60-second session
with `signSession()` and forwards it as the session cookie (plus an `Origin` header),
so the app runs its usual `session()` / `requireMember()` / action role checks. Apps
have no MCP-specific auth code and can't tell a gateway call from a browser call.

**Who is calling.** Pocket ID is the OAuth authorization server; the console is only
the protected resource. An MCP client gets 401 with a pointer to
`/.well-known/oauth-protected-resource/mcp`, signs the member in at Pocket ID asking for
`resource=<origin>/mcp`, and sends the access token as `Authorization: Bearer`.
`authenticateMcp()` then:

1. verifies the JWT against Pocket ID's keys (issuer, expiry, `typ: at+jwt`);
2. requires its audience to be `<origin>/mcp` — Pocket ID sets that only for a client
   granted access to the API registered with that address (setup: `docs/pocket-id-setup.md`
   §5). `MCP_CLIENT_IDS` (unset by default) additionally accepts tokens whose audience
   is one of the listed Pocket ID client IDs, for a client that doesn't send `resource`;
3. fetches the member's name and groups from Pocket ID's userinfo endpoint (access
   tokens don't carry groups), cached per token for 60 seconds.

**Rules to keep:**

- `/mcp` is bearer-only and outside `/api`. Never let it accept the session cookie: it
  has no same-origin check, so a cookie would make it callable from any website.
- Never accept a token on audience alone being *some* Pocket ID client: that would let
  any app registered in the same Pocket ID act on the mini apps.
- The gateway adds no permissions of its own. If something should be off-limits to MCP
  clients, enforce it in the app's action.

In local dev without a Pocket ID, get a token from `/api/auth/dev-token?name=Ada&groups=family`
and send it as the bearer (talk to the Worker on `:8787`, or `:5173` through Vite):

```bash
TOKEN=$(curl -s 'http://localhost:8787/api/auth/dev-token' | jq -r .token)
curl -s http://localhost:8787/mcp -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

The mini apps must be running too (`cd apps/<slug> && pnpm dev`).

## Authorization

There is no admin flag anywhere. `hasGroup(principal, name)` against the session's
groups is the whole model:

- `ADMIN_GROUP` (default `admins`) — site operators.
- `<slug>-admins` — admins of one mini app (checked by that app).
- An app's `ALLOWED_GROUPS` — every group that may use it at all. The list is
  exhaustive: admins get in only if their group is listed, and an empty list means
  nobody.

The landing grid mirrors that: a registry row is shown only to members of one of its
`groups` (required; same rules). Keep `groups` equal to the app's `ALLOWED_GROUPS`. It
decides visibility only; the app enforces access.

To change who can do what, change group membership in Pocket ID.

## Adding a mini app to the grid

`pnpm new-app` appends the app's row to `mini-apps.json`; fill in its card fields (and
`groups`) and redeploy the host. An app trusts sessions because it carries the same
`SESSION_PUBLIC_KEY`; its row is the only server-side registration, and it also gives the
MCP gateway a binding to the app — so the app must be deployed before the host. See
[`docs/hosting-a-mini-app.md`](./docs/hosting-a-mini-app.md).

## Deployment

`alchemy.run.ts` deploys the Worker (`pnpm deploy:cloudflare`); `wrangler.toml` is
**dev-only**. The committed literals at the top of `alchemy.run.ts`
(`ALLOWED_PRODUCTION_ORIGIN`, `SESSION_PUBLIC_KEY`, `POCKET_ID_ISSUER`,
`POCKET_ID_CLIENT_ID`, `ADMIN_GROUP`) are the production config; the two secrets come
from `.env`, which holds prod values only — dev reads `.env.dev` (see
[`docs/secrets.md`](./docs/secrets.md)). The deploy throws while a
required literal is still a placeholder.

The domain binds as a Custom Domain (the catch-all) automatically at deploy once
`ALLOWED_PRODUCTION_ORIGIN` is your real domain — Cloudflare creates the DNS record +
TLS cert; only the zone must exist (see [`docs/domain-setup.md`](./docs/domain-setup.md)).
With the placeholder still in place you only get the workers.dev URL, and sign-in works
there only if that URL's callback is allowed in Pocket ID.

## Troubleshooting

- **"Sign-in failed" after returning from Pocket ID** — the callback URL registered in
  Pocket ID doesn't match `<origin>/api/auth/callback`, the client secret is wrong, or
  the sign-in took longer than 10 minutes. `wrangler tail` shows the underlying error.
- **"You're not allowed to access this site"** — the member isn't in a group allowed on
  the OIDC client in Pocket ID.
- **"Could not reach the sign-in service"** — `POCKET_ID_ISSUER` is wrong or Pocket ID
  is down.
- **Admin link not showing in Settings** — the member isn't in `ADMIN_GROUP`, or was
  added less than 15 minutes ago (sign out and in to pick it up at once).
- **403 "Cross-site request blocked"** — a non-GET request without an `Origin` header
  (curl) or from another origin.
- **A mini app says "Not signed in" right after signing in** — its `SESSION_PUBLIC_KEY`
  doesn't match the console's.
- **MCP client can't sign in / "resource or scope parameter is invalid"** — the API for
  `<origin>/mcp` isn't registered in Pocket ID, or the client hasn't been granted
  access to it (`docs/pocket-id-setup.md` §5).
- **MCP client signs in but every request is 401** — the token wasn't issued for
  `<origin>/mcp` (the client didn't send `resource`). Add its Pocket ID client ID to
  `MCP_CLIENT_IDS`.
- **An app's card is missing** — no row in `mini-apps.json`, the console wasn't
  redeployed, or the member is in none of its `groups` (group changes take up to 15
  minutes to reach the session). A malformed row makes `/api/my-apps` answer 500 —
  `wrangler tail` names the row.
- **An app's tools are missing** — the app isn't in `mini-apps.json`, isn't deployed
  (or running, in dev), or the member isn't allowed into it. `wrangler tail` logs the
  reason for anything other than "not allowed".
- **Console deploy fails on a service binding** — an app listed in `mini-apps.json`
  hasn't been deployed to this stage yet. Deploy it first, or remove its row.
- **Port 8787 in use** — see
  [`../../docs/port-troubleshooting.md`](../../docs/port-troubleshooting.md)
