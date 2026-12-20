# Hosting a mini app at a subpath

Each mini app is an **independent Cloudflare Worker** (its own D1 + Durable Object) that
claims a path on the shared hostname. Apps normally live at `apps/<slug>` in this
workspace, scaffolded by `pnpm new-app <slug>`; an app in an external repo can join the
domain too as long as it follows the same contract. The host serves the landing grid at
`/` and a catch-all for everything else; a child app on `/<slug>/*` overrides the
catch-all because Cloudflare resolves the **most-specific route first**.

The doc has two parts:

- **Part A — the subpath contract.** Apps scaffolded by `pnpm new-app` already comply
  with all of it; read it as reference, or as a conversion checklist for an external
  app that wasn't built from the template.
- **Part B — adding it to the landing grid.** The one manual step. Other docs link here.

Throughout, replace `guestbook` with your app's slug.

## Part A — The subpath contract

### 1. Vite base path

`client/vite.config.ts`:

```ts
export default defineConfig({
  base: '/guestbook/', // rewrites every built asset URL under the subpath
  plugins: [react(), tailwindcss()],
})
```

In dev, the proxy key must carry the prefix too — the client requests
`/guestbook/api/...`:

```ts
proxy: {
  '/guestbook/api': { target: 'http://localhost:8788', changeOrigin: true, ws: true },
}
```

### 2. React Router basename

`client/src/routes/index.tsx`:

```ts
export const router = createBrowserRouter(
  [/* ...routes... */],
  { basename: import.meta.env.BASE_URL }, // = '/guestbook/' in this build
)
```

Use relative `<Link>`s as usual — the basename is applied automatically.

### 3. Client API + WebSocket calls must be base-relative

The child Worker is reached at `/guestbook/...`, so API calls must include the base.
`import.meta.env.BASE_URL` is `'/guestbook/'` (note the trailing slash):

```ts
// REST
await fetch(`${import.meta.env.BASE_URL}api/users`)        // -> /guestbook/api/users

// WebSocket
const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
const ws = new WebSocket(`${proto}//${location.host}${import.meta.env.BASE_URL}api/ws`)
// -> wss://<domain>/guestbook/api/ws
```

### 4. Server (Hono) must account for the path prefix

The Worker is bound to `/guestbook*`, so it receives the full path including the prefix.
Mount the whole app under the base path so your existing `/api/...` handlers match:

```ts
// receives /guestbook/api/users -> matches app.get('/api/users', ...)
const app = new Hono<AppEnv>().basePath('/guestbook')
```

(Consequence in dev: the worker 404s at a bare `/api/...` — always go through the
prefixed path, or the Vite proxy.)

### 5. Alchemy route + worker-first asset serving + own infrastructure

In the child app's `alchemy.run.ts`, bind the subtree route, keep the SPA fallback, and
set `run_worker_first` so the worker sees every request. Give the app its **own** D1 and
Durable Object (full isolation):

```ts
export const worker = await Worker('worker', {
  name: `${app.name}-${app.stage}`,
  entrypoint: './server/src/index.ts',
  bindings: { DB: database, DURABLE_OBJECT: durableObject, ASSETS: staticAssets, SESSION_PUBLIC_KEY, ADMIN_GROUP },
  assets: {
    html_handling: 'auto-trailing-slash',
    not_found_handling: 'single-page-application',
    run_worker_first: true,
  },
  routes: [
    'example.com/guestbook/*',
  ],
})
```

Only `/guestbook/*` is claimed — the bare `/guestbook` path is deliberately left to the
host's catch-all, so **every inbound link must use the trailing-slash form
`/guestbook/`**. Template-scaffolded apps derive the route from
`ALLOWED_PRODUCTION_ORIGIN` automatically once it is set to the real domain
(edit the literal in the app's `alchemy.run.ts`).

`run_worker_first` matters because assets are uploaded at dist-root keys
(`/assets/x.js`) while the page requests them under the subpath
(`/guestbook/assets/x.js`) — without it, asset requests 404 in the worker. The worker's
default export must therefore proxy every non-API path to the `ASSETS` binding with the
prefix stripped; see the template's `server/src/index.ts` default export for the
reference implementation:

```ts
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/guestbook/api' || url.pathname.startsWith('/guestbook/api/')) {
      return app.fetch(request, env, ctx)
    }
    // Assets are keyed at dist root; unknown paths fall through to index.html (SPA).
    url.pathname = url.pathname.slice('/guestbook'.length) || '/'
    return env.ASSETS.fetch(new Request(url.toString(), request))
  },
}
```

### 6. Trust the host's session

The app does no sign-in of its own. The host console sets a session cookie for the
whole origin; the app verifies it with the **same** `SESSION_PUBLIC_KEY` the console
uses, and needs:

- the workspace's `packages/auth` (`verifySession`, `hasGroup`, and the Hono
  middleware `session()` / `sameOriginOnly()` / `requireMember()`); the app's
  `server/src/auth.ts` adds its own rules on top (`requireAdmin()`, `REQUIRED_GROUP`).
- `SESSION_PUBLIC_KEY` and `ADMIN_GROUP` bindings (literals in `alchemy.run.ts`; the
  dev values in `wrangler.toml`).
- **No CORS middleware**, and `sameOriginOnly()` on the API: the session is a cookie,
  so state-changing requests from other origins must be refused.
- Client sign-in is a link to the host: `/api/auth/login?returnTo=<this page>`. When
  the API answers 401, `POST /api/auth/refresh` (also on the host) and retry — see the
  template's `client/src/lib/api.ts`. In dev, the app's Vite config proxies `/api/auth`
  to the console's Worker on :8787, so the console must be running too.

Who may use or administer the app is decided by Pocket ID groups — see
[`pocket-id-setup.md`](./pocket-id-setup.md) §3.

### 7. Actions for the MCP gateway (optional)

The host's MCP gateway (`/mcp`) offers each app's actions to MCP clients as tools. To
take part, the app serves two routes behind its member check:

- `GET /<slug>/api/actions` → `{ app, actions: [{ name, title, description, readOnly, inputSchema }] }`,
  listing only what the caller may run (`inputSchema` is JSON Schema);
- `POST /<slug>/api/actions/:name` with the input as a JSON body → the result as a JSON
  object, or `{ error }` with a 4xx status.

The gateway calls them through a service binding, with the member's session as the
usual cookie and an `Origin` header, so the app needs nothing MCP-specific. Template
apps get both routes from their actions layer (`server/src/actions`).

## Part B — Add it to the landing grid

One edit in `apps/console` (`pnpm new-app` has already made the second), then deploy.

### 1. Landing-grid card — `client/src/apps.ts`

```ts
{ slug: 'guestbook', name: 'Guestbook', description: '…', path: '/guestbook/', icon: '📖', accent: 'from-rose-400 to-orange-300' }
```

`path` MUST be `/<slug>/` **with the trailing slash** — it's a real cross-document link,
and the child Worker only claims `/<slug>/*`; the bare `/<slug>` URL falls to the host's
catch-all and won't render the app.

Add `group: 'family'` to show the card only to members of that Pocket ID group. This
only hides the card — the app enforces access itself, through its `REQUIRED_GROUP`.

### 2. Register it with the MCP gateway

`pnpm new-app` already did this. For an app that wasn't scaffolded here, add its slug
to `apps/console/mini-apps.json` and a dev binding to `apps/console/wrangler.toml`:

```toml
[[services]]
binding = "APP_GUESTBOOK"          # APP_ + the slug, upper-cased, "-" → "_"
service = "<the app's dev Worker name>"
```

In production the console binds `<workspace>-<slug>-mini-app-<stage>`; an app whose
Worker is named differently needs its own `WorkerRef` in the console's `alchemy.run.ts`.
The app must serve the action manifest and runner (§7 above) to show up as tools. To
keep an app out of the gateway, leave its slug out of `mini-apps.json`.

### 3. Deploy the app, then redeploy the host

```bash
cd apps/guestbook && pnpm run deploy:cloudflare
cd ../console && pnpm run deploy:cloudflare
```

The order matters: the host's deploy binds every Worker listed in `mini-apps.json` and
fails if one doesn't exist yet.

An app is part of the site because it is routed on the same origin and carries the same
`SESSION_PUBLIC_KEY`; the slug in `mini-apps.json` is the only server-side registration,
and it exists only for the MCP gateway.
