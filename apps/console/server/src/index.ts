/**
 * Catch-all host Worker + sign-in for the whole domain.
 *
 * This repo is the HOST for many independent mini apps served on one hostname via
 * Cloudflare path-based routing. This Worker is bound to the zone root (`<domain>/*`)
 * and serves the landing-grid SPA plus an SPA fallback for any path not claimed by a
 * more-specific child app Worker (static serving is handled by the `assets` binding).
 *
 * It is also the only Worker that talks to Pocket ID: members sign in at /api/auth/*
 * (see auth-routes.ts) and get a session cookie that every mini app on the origin
 * verifies for itself. Who may do what is decided by Pocket ID groups in that session.
 *
 * And it is the MCP gateway (/mcp, see mcp.ts): one endpoint through which an MCP
 * client reaches every mini app's actions as the signed-in member.
 */

import { Hono } from 'hono'
import type { Context } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import { SessionKeyError } from '@console-and-mini-apps-template/auth'
import type { MyAppsResponse } from '@console-and-mini-apps-template/console-shared'
import { requireMember, sameOriginOnly, session, type AppEnv } from './auth'
import { visibleApps } from './apps'
import type { Env } from './types'
import { authRoutes } from './auth-routes'
import { authenticateMcp, MCP_PATH, RESOURCE_METADATA_PATH, resourceMetadata } from './mcp-auth'
import { serveMcp } from './mcp'

const app = new Hono<AppEnv>()

// The session is a cookie, so reject state-changing requests sent from other sites.
// There is deliberately no CORS middleware: the API is same-origin only.
app.use('/api/*', sameOriginOnly())
app.use('/api/*', session())

// Security headers on every API response (nosniff, frame-options, referrer policy, …).
// The client's own responses get theirs (incl. the CSP) from client/public/_headers.
app.use('/api/*', secureHeaders())

// An unusable SESSION_PUBLIC_KEY is our misconfiguration, not a signed-out caller:
// say so with a 500 instead of letting every request look unauthenticated.
app.onError((err, c) => {
  console.error(err instanceof SessionKeyError ? 'Session key error:' : 'Unhandled error:', err)
  return c.json({ error: err instanceof SessionKeyError ? 'Server misconfigured' : 'Internal error' }, 500)
})

/**
 * GET /api - health check
 */
app.get('/api', (c) => c.text('😁'))

app.route('/api/auth', authRoutes)

/**
 * GET /api/my-apps - the landing-grid cards this member may see (apps.ts). The client
 * holds no app list of its own, so a visitor never learns about an app they can't open.
 */
app.get('/api/my-apps', requireMember(), (c) =>
  c.json<MyAppsResponse>({ apps: visibleApps(c.env, c.var.member) }),
)

/**
 * GET /.well-known/oauth-protected-resource[/mcp] - tells an MCP client that the
 * gateway's sign-in is Pocket ID (RFC 9728). Public by design.
 */
app.get('/.well-known/oauth-protected-resource', (c) => metadataResponse(c))
app.get(RESOURCE_METADATA_PATH, (c) => metadataResponse(c))

function metadataResponse(c: Context<AppEnv>) {
  const metadata = resourceMetadata(c)
  return metadata ? c.json(metadata) : c.notFound()
}

/**
 * /mcp - the MCP gateway to every mini app (mcp.ts). Authenticated by a Pocket ID
 * access token only (mcp-auth.ts): it is outside /api on purpose, so neither the
 * session cookie nor the same-origin check applies here.
 */
app.all(MCP_PATH, async (c) => {
  const member = await authenticateMcp(c)
  if (member instanceof Response) return member
  const token = (c.req.header('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  return serveMcp(c, member, token)
})

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(request, env, ctx)
  },
}
