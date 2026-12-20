/**
 * Cloudflare Worker with WebSocket for real-time user updates
 *
 * This is the main API entry point for the mini app. The caller's identity comes from
 * the session cookie set by the host console (see auth.ts) — routes never take an
 * identity from the request body.
 *
 * App data lives behind the actions layer (server/src/actions): each action is mounted
 * here as a REST route via `route()`, which is where its role check and input
 * validation run.
 */

import { Hono } from 'hono'
import type { Context } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import { SessionKeyError } from '@starter/auth'
import type { Env } from './types'
import { APP_SLUG, BASE_PATH } from './config'
import { Broadcaster } from './durable-object'
import { createDb } from './db/client'
import { AppError } from './errors'
import {
  isAdmin,
  isAllowedOrigin,
  requireMember,
  sameOriginOnly,
  session,
  type AppEnv,
} from './auth'
import {
  actions,
  describeActions,
  joinApp,
  leaveApp,
  listUsers,
  resetApp,
  runAction,
  type AnyAction,
} from './actions'

type Ctx = Context<AppEnv>

// The app is served under /<slug>/ on the shared domain; basePath keeps every
// handler's route written as /api/* while matching /<slug>/api/* on the wire.
const app = new Hono<AppEnv>().basePath(BASE_PATH)

// The session is a cookie, so reject state-changing requests sent from other sites.
// There is deliberately no CORS middleware: the API is same-origin only.
app.use('/api/*', sameOriginOnly())
app.use('/api/*', session())

// Security headers on every API response (nosniff, frame-options, referrer policy, …).
// Skipped for WebSocket upgrades: a 101 response's headers are immutable. The client's
// own responses get their headers (incl. the CSP) from client/public/_headers.
const apiSecureHeaders = secureHeaders()
app.use('/api/*', (c, next) => (c.req.header('Upgrade') === 'websocket' ? next() : apiSecureHeaders(c, next)))

// An unusable SESSION_PUBLIC_KEY is our misconfiguration, not a signed-out caller:
// say so with a 500 instead of letting every request look unauthenticated.
app.onError((err, c) => {
  console.error(err instanceof SessionKeyError ? 'Session key error:' : 'Unhandled error:', err)
  return c.json({ error: err instanceof SessionKeyError ? 'Server misconfigured' : 'Internal error' }, 500)
})

/** Turn an AppError into its status; anything else is logged and answered with a 500. */
function errorResponse(c: Ctx, error: unknown, fallback: string) {
  if (error instanceof AppError) return c.json({ error: error.message }, error.status)
  console.error(`${fallback}:`, error)
  return c.json({ error: fallback }, 500)
}

/**
 * Mount an action as a REST route. Put `requireMember()` before it: that answers 401
 * when signed out and 403 when the member isn't allowed into the app, and sets
 * `c.var.member`. `extract` pulls the raw input out of the request (query string, JSON
 * body, path params); the action's zod schema validates it (400), and an admin-only
 * action answers 403 to everyone else. This is the ONLY way app-data endpoints should
 * be added.
 */
function route(action: AnyAction, extract: (c: Ctx) => unknown, fallback: string, status: 200 | 201 = 200) {
  return async (c: Ctx) => {
    try {
      const member = c.var.member
      const ctx = { env: c.env, db: createDb(c.env.DB), member, isAdmin: isAdmin(c.env, member) }
      return c.json(await runAction(action, ctx, await extract(c)), status)
    } catch (error) {
      return errorResponse(c, error, fallback)
    }
  }
}

// Extractors for route(): no input, and a JSON body (empty object when it doesn't parse).
const noInput = () => ({})
const jsonBody = (c: Ctx): Promise<unknown> => c.req.json().catch(() => ({}))

/**
 * POST /api/add-user - Add the signed-in member to the app (or refresh their row)
 */
app.post('/api/add-user', requireMember(), route(joinApp, noInput, 'Failed to add user'))

/**
 * DELETE /api/remove-user - Remove the signed-in member's own row
 */
app.delete('/api/remove-user', requireMember(), route(leaveApp, noInput, 'Failed to remove user'))

/**
 * GET /api/users - Get all users (members only).
 *
 * The reference app-data endpoint: an action (actions/users.ts) mounted with `route()`.
 * Copy this shape for new endpoints.
 */
app.get('/api/users', requireMember(), route(listUsers, noInput, 'Failed to fetch users'))

/**
 * POST /api/reset - Reset event (admin only; the action's role enforces it)
 * Broadcasts reset message and clears all other users
 */
app.post('/api/reset', requireMember(), route(resetApp, jsonBody, 'Failed to reset'))

/**
 * GET /api/actions - The action manifest: every action this member may run, with the
 * JSON Schema of its input. The host console's MCP gateway turns each one into a tool.
 */
app.get('/api/actions', requireMember(), (c) => {
  const member = c.var.member
  return c.json({ app: APP_SLUG, actions: describeActions(actions, { isAdmin: isAdmin(c.env, member) }) })
})

/**
 * POST /api/actions/:name - Run any registered action by name, with its input as the
 * JSON body. Same role check and validation as the action's own REST route.
 */
app.post('/api/actions/:name', requireMember(), (c) => {
  const name = c.req.param('name')
  const action = actions.find((candidate) => candidate.name === name)
  if (!action) return c.json({ error: `Unknown action: ${name}` }, 404)
  return route(action, jsonBody, `Failed to run ${name}`)(c)
})

/**
 * GET /api/ws - WebSocket endpoint for real-time updates (members only)
 * Forwards to Durable Object for connection management
 */
app.get('/api/ws', requireMember(), async (c) => {
  const upgradeHeader = c.req.header('Upgrade')

  if (upgradeHeader !== 'websocket') {
    return c.text('Expected WebSocket upgrade', 426)
  }

  // A WebSocket handshake is a GET, so sameOriginOnly() doesn't cover it. Browsers
  // send Origin on every handshake; refuse sockets opened by pages on other sites.
  const origin = c.req.header('Origin')
  if (origin && !isAllowedOrigin(origin, c)) {
    return c.json({ error: 'Cross-site request blocked' }, 403)
  }

  // Forward WebSocket upgrade to Durable Object
  const id = c.env.DURABLE_OBJECT.idFromName('default')
  const stub = c.env.DURABLE_OBJECT.get(id)

  return stub.fetch(new Request('http://do/ws', {
    headers: c.req.raw.headers,
  }))
})
/**
 * GET /api - Root api endpoint - Used for health check
 */
app.get('/api', (c) => {
  return c.text('😁')
})

// Export Durable Object
export { Broadcaster }

// Export Worker fetch handler. run_worker_first routes every request here, so
// anything that isn't the API is proxied to the ASSETS binding.
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)

    // API + WebSocket routes stay on Hono
    if (url.pathname === `${BASE_PATH}/api` || url.pathname.startsWith(`${BASE_PATH}/api/`)) {
      return app.fetch(request, env, ctx)
    }

    // Assets are uploaded at dist-root keys; strip the subpath before lookup.
    // Unknown paths fall through to index.html via not_found_handling (SPA).
    url.pathname = url.pathname.slice(BASE_PATH.length) || '/'
    return env.ASSETS.fetch(new Request(url.toString(), request))
  },
}
