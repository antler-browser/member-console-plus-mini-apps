# Pocket ID setup

Members sign in with [Pocket ID](https://pocket-id.org): a small self-hosted sign-in
service where people use passkeys and an admin manages members and groups through its
own web UI. This site never stores passwords, members or groups — it asks Pocket ID who
someone is and which groups they are in.

The host console is the **only** app that talks to Pocket ID. It signs the member in
once and sets a session cookie that every mini app on the domain verifies for itself
(see "How sign-in works" in [`../CLAUDE.md`](../CLAUDE.md)).

## 1. Host Pocket ID

Pocket ID is a Go service with its own database, so it **cannot run on Cloudflare
Workers** — host it anywhere that runs a container or a binary (a small VM, Fly, a home
server) behind HTTPS, following <https://pocket-id.org/docs/setup/installation>. Give
it its own hostname, e.g. `https://id.example.com`, and create the first admin there.

A ready-made option lives in this repo: [`infra/pocket-id`](../../../infra/pocket-id/README.md)
runs it on Railway (service + volume as code) behind a Cloudflare Worker that gives it
your hostname.

Passkeys are tied to that hostname: changing it later invalidates everyone's passkeys.

## 2. Create the OIDC client

In Pocket ID's admin UI, add an OIDC client for this site:

| Setting | Value |
|---|---|
| Name | anything, e.g. your site's name (members see it when signing in) |
| Callback URL | `https://<your-domain>/api/auth/callback` |
| Public client | off (the console keeps a client secret) |
| PKCE | on |

Copy the **client ID** and the **client secret** (the secret is shown once).

Before your real domain is attached, the console is reachable only at its
`*.workers.dev` URL; to sign in there, add `https://<that-url>/api/auth/callback` as a
second callback URL. `pnpm deploy:cloudflare` prints the exact URL to allow.

Then decide **who can sign in**: on the client's access settings, either allow all
users or pick the groups that may use this site. Someone outside them is turned away
by Pocket ID and sees a "not allowed" page here.

## 3. Create groups

Permissions on this site are Pocket ID **group names** (the group's *name*, not its
friendly name):

| Group | Effect |
|---|---|
| `admins` (the `ADMIN_GROUP` literal in each `alchemy.run.ts`) | Operator of the whole site: admin in every mini app that lists `admins` in its `ALLOWED_GROUPS`, and sees "Manage members" in Settings |
| `<slug>-admins` | Admin of that one mini app only (they must also be in one of its `ALLOWED_GROUPS` to get in) |
| any group an app lists in its `ALLOWED_GROUPS` | May use that app at all. The list is exhaustive: nobody outside it gets in, admins included |

Create `admins` and put yourself in it. Create the others as you need them.

A group change reaches the apps the next time the member's session refreshes — at most
15 minutes later.

## 4. Point the console at it

`pnpm setup-project --pocket-id-issuer https://id.example.com --pocket-id-client-id <id>`
writes these for you; by hand, edit `alchemy.run.ts`:

```ts
const POCKET_ID_ISSUER = 'https://id.example.com'
const POCKET_ID_CLIENT_ID = '<client id>'
```

and put the secret in `.env`:

```
POCKET_ID_CLIENT_SECRET=<client secret>
```

Then `pnpm run deploy:cloudflare`. The deploy refuses to run while any of these (or the
session key from `pnpm setup-project`) is still a placeholder.

## 5. Let MCP clients sign in (optional)

The console's MCP gateway (`https://<your-domain>/mcp`) lets a member use the mini apps
from a chat app or coding agent. Those clients sign the member in **at Pocket ID
directly**, so this is set up here, not in the console. It needs Pocket ID v3.2 or
later (the "APIs" feature).

**a. Register the gateway as an API.** Administration → APIs → add one:

| Setting | Value |
|---|---|
| Name | anything, e.g. `Mini apps` |
| Resource | `https://<your-domain>/mcp` — exactly the URL members will connect to |

No permissions are needed. This is what makes Pocket ID issue access tokens *for the
gateway*; the console refuses tokens issued for anything else.

**b. Create a client for each MCP product** (one for Claude, one for another product…):

| Setting | Value |
|---|---|
| Name | e.g. `Claude` (members see it when signing in) |
| Callback URLs | the product's OAuth callback. Claude: `https://claude.ai/api/mcp/auth_callback` and `https://claude.com/api/mcp/auth_callback`. Claude Code and other local tools: `http://localhost/callback` and `http://127.0.0.1/callback` |
| Public client | on (these clients keep no secret) |
| PKCE | on |
| Access token lifetime | 15 minutes, to match the site's sessions |

Allow the same users or groups as on the site's own client (§2). Then, on the API from
step a, grant this client **user-delegated access** ("on behalf of a user").

**c. Connect.** A member adds `https://<your-domain>/mcp` as a custom connector / remote
MCP server in their client and enters the **client ID** from step b where the client
asks for an OAuth client ID (in Claude: the connector's advanced settings; leave the
secret empty). They sign in with their passkey once; every mini app they may use
appears as tools named `<app>_<action>`.

Nothing changes in the console's configuration: it finds Pocket ID through the
`POCKET_ID_ISSUER` it already has.

**Skipping the client ID.** Pocket ID can also accept clients that identify themselves
with a *client ID metadata document*, which removes steps b and the pasted ID:
enable "Client ID metadata documents" under Administration → Configuration → Features,
allow the product's document URL on the OIDC tab, and allow metadata-document clients
on the API from step a. Members then see a "not registered by your administrator"
notice when signing in. This path is described in Pocket ID's docs but has not been
tried with this template.

**Things to know**

- MCP calls run as the member, with exactly the permissions they have in the browser.
- Removing someone from a group, or disabling them, reaches MCP clients within about a
  minute (the gateway re-reads their groups from Pocket ID); revoking the client's
  access in Pocket ID takes effect when the access token expires.
- If a client signs in but every call is refused, it isn't asking Pocket ID for a token
  for the gateway. As a fallback, list its client ID in `MCP_CLIENT_IDS` (a binding in
  the console's `alchemy.run.ts`, comma-separated) and redeploy the console.

## Local development

`pnpm dev` needs **no Pocket ID**. While no local client is configured, "Sign in" signs
you in as a made-up member in the `admins` group. To be someone else, open the dev-only
route directly:

```
http://localhost:5173/api/auth/dev-login?name=Ada&groups=family,check-in-admins
http://localhost:5173/api/auth/dev-login?groups=            # a member in no groups
http://localhost:5173/api/auth/dev-login?ttl=30             # session expires in 30s
```

That route exists only when `wrangler.toml` sets `DEV_FAKE_LOGIN`; production never
binds it.

### Local Pocket ID

To exercise the real flow (the redirect, passkeys, refresh, group changes):

```bash
docker compose -f docker-compose.pocket-id.yml up -d     # from the repo root
```

1. Open <http://localhost:1411>, create the admin, and add a passkey.
2. Create an OIDC client with callback URL `http://localhost:5173/api/auth/callback`
   (the console's dev origin — also the callback when you sign in from a mini app).
3. In `apps/console/.env.dev` (dev only — `.env` holds the production client) set
   `POCKET_ID_CLIENT_ID` and `POCKET_ID_CLIENT_SECRET`.
4. Restart `pnpm dev`. "Sign in" now goes to the local Pocket ID.

Comment those two lines out in `.env.dev` (and restart) to go back to the made-up member.

To try an MCP client against the local Pocket ID, follow §5 there with the resource
`http://localhost:5173/mcp` and connect the client to that URL. Without a Pocket ID,
`/api/auth/dev-token` gives a bearer token the gateway accepts in dev (see "MCP
gateway" in [`../CLAUDE.md`](../CLAUDE.md)).

## Things to know

- **Signing out** ends the session on this site only. The member is still signed in to
  Pocket ID, so "Sign in" is one click until that session ends too.
- **Removing someone**: take them out of the group (or disable them) in Pocket ID. They
  lose access at their next session refresh, within 15 minutes.
- **If Pocket ID is down**, nobody new can sign in and sessions stop refreshing, so
  members drop out within 15 minutes. Apps themselves keep running.
