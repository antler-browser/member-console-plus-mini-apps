# CLAUDE.md for __SLUG_TITLE__

This file provides guidance to Claude Code (claude.ai/code) when working with code in this app.

## Project Overview

A mini app living at `apps/__SLUG__` inside a multi-app workspace, served under
`/__SLUG__/` on the shared domain (Vite `base`, React Router `basename`, and Hono
`basePath('/__SLUG__')` are already wired — client API calls are
`import.meta.env.BASE_URL`-relative). Members sign in through the host console
(Pocket ID behind it) and arrive here already authenticated by a session cookie.
SQLite database, WebSocket for real-time updates, REST API for backend endpoints.

### Project Structure

This is a pnpm workspace monorepo with three packages:

| Package | Description |
|---------|-------------|
| `client/` | React frontend |
| `server/` | Cloudflare Workers, D1 (SQLite), Durable Objects (WebSocket) |
| `shared/` | Shared utilities (session verification) |

### Key Files

#### Client (`/client/`)

- `/client/src/components/` - React components
  - `Avatar.tsx` - User avatar or placeholder
  - `AdminSection.tsx` - Admin-only controls for resetting the event
  - `Footer.tsx` - Footer with attribution link
- `/client/src/hooks/` - React hooks
  - `useSession.tsx` - Auth state, exports `SessionProvider` and the `useSession()` hook
  - `useWebSockets.ts` - WebSocket connection hook for real-time updates
- `/client/src/lib/api.ts` - `apiFetch()` (this app's API, with session refresh), `signIn()`, `signOut()`
- `/client/src/routes/` - Route components
  - `index.tsx` - React Router root route
  - `home.tsx` - Home page
  - `not-found.tsx` - 404 page
- `/client/src/app.tsx` - Main component with React Router and the session provider
- `/client/src/main.tsx` - Entry point
- `/client/public/icon.webp` - Mini app icon
- `/client/vite.config.ts` - Vite configuration with proxies to this app's worker and the console's sign-in routes

#### Server (`/server/`)

- `/server/src/index.ts` - Cloudflare Workers entry point with Hono router, the `route()` helper that mounts actions as REST endpoints, and WebSocket handling
- `/server/src/actions/` - The actions layer: every operation on app data, defined once with its role and zod input schema (`types.ts`, `users.ts`, registry in `index.ts`, `manifest.ts` for the list the MCP gateway reads)
- `/server/src/auth.ts` - This app's auth rules on top of `packages/auth`: `requireMember()` (with `REQUIRED_GROUP`), `requireAdmin()`, `isAdmin()`, `adminGroups()`; re-exports `session()`, `sameOriginOnly()`
- `/server/src/config.ts` - `APP_SLUG` and `BASE_PATH`
- `/server/src/broadcast.ts` - `broadcast(env, event, data)`: send a real-time event to every connected client
- `/server/src/errors.ts` - `AppError`, `ValidationError`, `ForbiddenError`, `NotFoundError`: throw these to answer with a specific status
- `/server/src/durable-object.ts` - Durable Object class for real-time WebSocket connections (WebSocket message types defined inline)
- `/server/src/db/client.ts` - Database client factory for Cloudflare D1
- `/server/src/db/schema.ts` - Database schema (used by Drizzle Kit to generate migrations)
- `/server/src/db/models/index.ts` - Export file for all models
- `/server/src/db/models/users.ts` - User database model
- `/server/src/db/migrations/` - D1 SQL migration files (auto-generated)
- `/server/drizzle.config.js` - Drizzle Kit configuration for migrations
- `/server/src/types.ts` - Type definitions for Cloudflare Workers environment bindings

#### Shared (`/shared/`)

- `/shared/src/index.ts` - Types and helpers this app's client and server both use (empty to start with)

#### Workspace auth package (`/packages/auth/` at the repo root, imported as `@starter/auth`)

Shared by the console and every app. A change there changes all of them, so don't edit it for one app's needs.

- `src/session.ts` - `verifySession`, `hasGroup`, the `Principal` type, `SessionKeyError`
- `src/hono.ts` (`@starter/auth/hono`) - `session()`, `sameOriginOnly()`, `requireMember(check?)`, `requireGroup()`, `isAllowedOrigin()`
- `src/jwt.ts` - Local First Auth `did:key` JWT verification. Not wired to any route (a seam for a planned guest sign-in); leave it alone unless asked

#### Root

- `/docs/` - App-specific documentation
  - `secrets.md` - The canonical secrets/env-var convention: three buckets, `.env` (prod) vs `.env.dev` (dev), the `[secrets]` gate, `alchemy.secret.env` bindings
- `../console/docs/pocket-id-setup.md` - Pocket ID: groups, and signing in locally
- `../../docs/` - Workspace-shared reference docs
  - `mini-app-examples.md` - Reference examples and links to other mini apps
  - `port-troubleshooting.md` - Port troubleshooting instructions
- `/scripts/` - Helper scripts
  - `build-client-if-missing.ts` - Builds client if dist doesn't exist (runs before dev via predev hook)
  - `run-dev-migrations.ts` - Database migration script for local development
- `alchemy.run.ts` - Alchemy deployment configuration for Cloudflare Workers
- `pnpm-workspace.yaml` - Workspace configuration
- `.alchemy/state.json` - Tracks your infrastructure (created after first deployment)
- `wrangler.toml` - Cloudflare configuration (used in development only)

---

## Getting Started

### Development Commands

All commands run from this app's directory:

```bash
pnpm install              # Install all workspace dependencies (any directory works)
pnpm run dev              # Start dev server
pnpm run dev:client       # Start only client dev server
pnpm run dev:server       # Start only Wrangler dev server (Cloudflare Workers local mode)
pnpm run build            # Build shared package, then client
pnpm run build:client     # Build only client package
```

**Pre-Dev Hook:** The `pnpm run dev` command automatically runs a `predev` hook that executes `build-client-if-missing.ts` to build the client if the dist folder doesn't exist.

**Sign-in needs the host console running too.** It serves `/api/auth/*` for the whole domain; in dev this app's Vite server proxies that path to the console's worker on :8787. In another terminal: `cd ../console && pnpm dev`.

**Note:** This is a pnpm workspace. All dependencies are installed at the root level. `pnpm dev` and `pnpm build` build `packages/auth` first; the server imports its compiled output.

---

## Architecture

### Authentication

This app does **no sign-in of its own**. The host console is the one OpenID Connect client of Pocket ID (a self-hosted sign-in service: passkeys, members, groups, admin UI). It signs a member in once and sets a session cookie for the whole domain; this app is on the same origin, so the browser sends it the cookie and the app verifies it.

**How it works:**
1. Client links to the console: `signIn()` → `/api/auth/login?returnTo=<this page>`
2. The member signs in at Pocket ID and comes back with a 15-minute session cookie (`Path=/`, HttpOnly)
3. Every request to this app's API carries the cookie automatically — no tokens in headers or bodies
4. `session()` middleware verifies it (`verifySession`, EdDSA signature against `SESSION_PUBLIC_KEY`) and sets `c.var.principal`
5. When it expires the API answers 401; `apiFetch()` calls the console's `POST /api/auth/refresh` and retries once

See `../console/CLAUDE.md` ("How sign-in works") for the console's side.

#### The principal

```ts
type Principal =
  | { kind: 'member'; id: string; name: string; email?: string; picture?: string; groups: string[] }
  | { kind: 'guest'; id: string }   // reserved — nothing produces guests yet
```

- `id` is Pocket ID's subject. Use it as the foreign key for anything a user owns. Never key on `email` or `name` — they can change.
- `groups` are Pocket ID group names, as of the member's last sign-in or refresh (so a change takes up to 15 minutes to arrive).

#### Protecting routes (server)

App data endpoints are actions mounted with `route()` (see "Adding an endpoint" below). `requireMember()` answers 401 / 403 and sets `c.var.member`; the action's `role` decides whether members or only admins may run it:

```ts
// Any member allowed into the app (401 otherwise; 403 if REQUIRED_GROUP is set and they're not in it)
app.post('/api/things', requireMember(), route(createThing, jsonBody, 'Failed to create thing', 201))

// Admins of this app only: the action has role: 'admin' (403 for everyone else)
app.delete('/api/things/:id', requireMember(), route(deleteThing, (c) => ({ id: Number(c.req.param('id')) }), 'Failed to delete thing'))
```

Routes that aren't JSON-in/JSON-out (the WebSocket upgrade, a file download, a redirect) stay plain Hono handlers behind the middleware:

```ts
import { hasGroup } from '@starter/auth'
import { requireMember, requireAdmin } from './auth'

app.get('/api/export.csv', requireAdmin(), async (c) => { ... })

// A custom group check
if (!hasGroup(c.var.principal, 'treasurers')) return c.json({ error: 'Forbidden' }, 403)
```

**Rules:**
- Take the caller's identity from `c.var.member` / `c.var.principal` only — never from the request body or a URL parameter.
- Every route that reads or writes member data needs `requireMember()` or `requireAdmin()`. Only the health check is public.
- Inside an action, the caller is `ctx.member` and `ctx.isAdmin`; validate everything else with the action's zod schema, not by hand.
- Don't add CORS middleware, and keep `sameOriginOnly()` on `/api/*`: auth is a cookie, so a request from another site would carry it.
- A WebSocket handshake is a GET, so `/api/ws` checks the session and the `Origin` itself — keep both checks if you add more sockets.

#### Who can do what

Authorization is Pocket ID groups — there is no admin column in the database:

| Who | How it is decided |
|---|---|
| May use the app | every signed-in member, or only members of `REQUIRED_GROUP` if set (`alchemy.run.ts`; `wrangler.toml` in dev) |
| Admin of this app | member of `__SLUG__-admins`, or of the site-wide `ADMIN_GROUP` (default `admins`) |

To make someone an admin, add them to the group in Pocket ID. Need another role? Create a group there and check it with `hasGroup`.

#### Auth states (client)

```tsx
import { useSession } from '../hooks/useSession'
import { apiFetch } from '../lib/api'

function MyComponent() {
  const { user, signedIn, forbidden, signIn } = useSession()

  if (forbidden) return <p>You don't have access to this app.</p>
  if (!signedIn) return <button onClick={signIn}>Sign in</button>

  const handleAction = async () => {
    // Authenticated automatically by the cookie; refreshes the session on 401
    const response = await apiFetch('things', { method: 'POST', ... })
    if (response.status === 401) signIn()   // refresh failed: the session is over
  }

  return <div>Welcome, {user?.name}!</div>
}
```

| State | Condition | What to Show |
|-------|-----------|--------------|
| Loading | `loading === true` | Loading spinner |
| Signed out | `signedIn === false` | Sign-in button |
| No access | `forbidden === true` | "Ask an admin" message |
| Signed in | `user !== null` | User content (`user.isAdmin` for admin UI) |

`user` is this app's own row for the member (added on load via `POST /api/add-user`). Always use `apiFetch` for this app's API, not bare `fetch`.

#### Signing in locally

No Pocket ID is needed in dev. With the console running, "Sign in" signs you in as a made-up member of `admins`. To test other cases, open (on the console's origin):

```
http://localhost:5173/api/auth/dev-login?name=Ada&groups=family            # a non-admin
http://localhost:5173/api/auth/dev-login?name=Cy&groups=__SLUG__-admins    # this app's admin
http://localhost:5173/api/auth/dev-login?ttl=30                            # expires in 30s
```

Cookies on `localhost` are shared across ports, so the session carries over to this app.

### Real-time Architecture

The app uses a **single Durable Object instance** (`idFromName: 'default'`) for WebSocket broadcasting:

1. **Client connects**: WebSocket upgrade request → Worker (verifies the session and origin) → Durable Object
2. **User action**: POST endpoint → Worker verifies the session → Saves to D1 → Notifies DO
3. **Broadcast**: Durable Object sends WebSocket message to all connected clients
4. **Auto-eviction**: Cloudflare automatically evicts DO when all connections close

### WebSocket Message Types

Defined inline in `/server/src/durable-object.ts` and `/server/src/index.ts`.

**Client ← Server:**
| Type | Description |
|------|-------------|
| `connected` | Initial connection confirmation |
| `user-joined` | New user or updated user profile |
| `user-left` | User removed |
| `reset` | An admin reset the event (carries the message to show) |

---

## API Reference

### REST Endpoints

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| `POST` | `/api/add-user` | Add the signed-in member (name + picture from the session); returns their row + `isAdmin` | Member |
| `DELETE` | `/api/remove-user` | Remove the signed-in member's own row | Member |
| `GET` | `/api/users` | Get all users from database | Member |
| `POST` | `/api/reset` | Broadcast a message and remove all other users | Admin |
| `GET` | `/api/actions` | The action manifest: every action the caller may run, with the JSON Schema of its input | Member |
| `POST` | `/api/actions/:name` | Run a registered action by name (input as the JSON body); same checks as its own route | Member (the action's role) |
| `GET` | `/api` | Health check | Public |

Non-GET requests must come from this site (`Origin` header) — with curl, add `-H "Origin: http://localhost:<vite-port>"` and the session cookie.

Errors are `{ "error": "<message>" }`: 400 for input the action's schema rejects, 401 signed out, 403 not allowed, 500 otherwise (the cause is logged, not returned).

### Actions are also MCP tools

The host console serves one MCP gateway (`/mcp`) for the whole site. It reads this app's
manifest (`GET /api/actions`) and offers every action in the `actions` registry to the
member's MCP client as a tool named `__SLUG___<action name>`, run through
`POST /api/actions/:name`. The gateway calls as the member, with their session, so role
checks, `REQUIRED_GROUP` and input validation apply unchanged; there is no MCP code in
this app. Consequences:

- **Registering an action publishes it as a tool.** Its `description` is what a model
  reads to decide when to call it: say what it does, units, defaults and side effects.
  Describe each input field with `.describe()` on the zod schema.
- Set `readOnly: true` on actions that only read, so clients can run them without asking.
- Inputs must be a JSON object the zod schema fully describes — don't read anything else
  from the request inside an action.
- To keep something away from MCP clients, don't make it an action: write a plain Hono
  route (as for the WebSocket) instead.

### Adding an endpoint (Claude: Follow These Instructions)

1. **Write the action** in `server/src/actions/<area>.ts` with `defineAction`: a snake_case `name`, `title`, `description`, `role` (`'member'` or `'admin'`), `readOnly: true` if it only reads, a zod `input` object schema (`import * as z from 'zod/v4'`), and `run(ctx, input)` returning a JSON object. `ctx` has `env`, `db`, `member` and `isAdmin`. Put queries in a model under `server/src/db/models/`; call `broadcast(ctx.env, event, data)` for real-time updates; throw `NotFoundError` / `ValidationError` / `ForbiddenError` from `../errors` for specific statuses.
2. **Register it** in `server/src/actions/index.ts` (import, re-export, append to `actions`).
3. **Mount it** in `server/src/index.ts`: `app.<method>('/api/<path>', requireMember(), route(action, extract, 'Failed to …'))`. `extract` builds the raw input from the request: `noInput`, `jsonBody`, or a function reading query/path params. Don't validate in the route; the schema does it.
4. **Document it** in the REST Endpoints table above.

### WebSocket Endpoint

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/ws` | Establish WebSocket connection for real-time updates (members only) |

---

## Database

### Commands

Run from workspace root unless noted:

```bash
pnpm db:generate-migrations  # Generate D1 migration files from schema (from /server/)
pnpm db:run-migrations       # Run all pending migrations on local D1 database
pnpm db:push                 # Push schema changes directly without migrations (from /server/)
pnpm db:studio               # Open Drizzle Studio for database inspection (from /server/)
```

### Migration Workflow

1. **Edit schema** in `/server/src/db/schema.ts`
2. **Generate migration**: `pnpm db:generate-migrations` (uses `drizzle.config.js` to read schema)
3. **Apply locally**: `pnpm db:run-migrations` (runs `run-dev-migrations.ts`)
4. **Deploy to production**: `pnpm run deploy:cloudflare` (Alchemy automatically applies migrations via `migrationsDir`)

### Database Queries

Use the Wrangler CLI to run SQL queries against D1 databases.

**Development (Local D1):**
```bash
pnpm wrangler d1 execute __APP_NAME__-dev-db --local --command "SELECT * FROM users;"
```

**Production (Remote D1):**
```bash
# Find the database name (format: __APP_NAME__-<stage>-db)
pnpm wrangler d1 list

# Run a query
pnpm wrangler d1 execute __APP_NAME__-prod-db --remote --command "SELECT * FROM users;"
```

Or log in to the Cloudflare dashboard, go to the D1 database, and run SQL queries directly.

---

## Deployment

This project uses [Alchemy](https://alchemy.run) for deployment to Cloudflare Workers.

### Configuration

- `alchemy.run.ts` - Alchemy configuration file defining the Cloudflare Worker, D1 database, and Durable Object bindings
- `.alchemy/state.json` - Created after first deployment, tracks infrastructure state
- `.env` - prod only: deploy creds and prod runtime secrets, read by the deploy (see `docs/secrets.md`)
- `.env.dev` - dev only: dev runtime values (`pnpm dev` runs `wrangler dev --env-file .env.dev`, never reading `.env`)

### Commands

```bash
pnpm run deploy:cloudflare  # Deploy to Cloudflare
pnpm run destroy:cloudflare # Destroy Alchemy deployment
```

No manual migration steps needed - everything is handled by `alchemy.run.ts` configuration.

---

## Reference

### Third Party Libraries

#### Client

- **React** - UI framework
- **Tailwind CSS** - Utility-first CSS framework
- **React Router** - Routing for the app
- **Vite** - Build tool and dev server

#### Server

- **Hono** - Lightweight REST API framework for Cloudflare Workers
- **Zod** - Input schemas for actions
- **Drizzle ORM** - TypeScript ORM for D1 database operations
- **Drizzle Kit** - Migration generator and database studio
- **Cloudflare Workers** - Serverless runtime environment
- **Cloudflare D1** - Serverless SQLite database
- **Cloudflare Durable Objects** - Stateful WebSocket coordination

#### Shared (hoisted to workspace root)

- **drizzle-orm** - Database ORM
- **jose** (via `packages/auth`) - Verifies the session cookie (EdDSA JWT)
- **@noble/curves**, **base58-universal**, **jwt-decode** (via `packages/auth`) - used only by the unwired `jwt.ts`

#### Development Tools

- **Alchemy** - Infrastructure as Code tool for deploying to Cloudflare

### Troubleshooting

**"Not signed in" (401) from the API:**
- Nobody is signed in, or the session expired and the refresh failed — call `signIn()`
- In dev: the host console isn't running, so `/api/auth/*` is unreachable
- `SESSION_PUBLIC_KEY` doesn't match the console's (in dev both come from the `wrangler.toml` files; in prod from each `alchemy.run.ts`)

**"Cross-site request blocked" (403):**
- A non-GET request without an `Origin` header (curl), or from another origin

**Signed in but 403:**
- `REQUIRED_GROUP` is set and the member isn't in it, or the route needs an admin
- The member was just added to the group — it takes up to 15 minutes (or sign out and in)

**Build Errors:**
- Run `pnpm install`
- Check TypeScript errors: `pnpm run build`

**Port Already in Use (8787):**
See [Port Troubleshooting](../../docs/port-troubleshooting.md)

**API 404s in dev when hitting the worker directly:**
The server mounts everything under the subpath (`basePath('/__SLUG__')`), so the API
lives at `http://localhost:<worker-port>/__SLUG__/api/...` — a bare `/api/...` request
returns 404. The Vite dev server proxies `/__SLUG__/api` to the worker for you.