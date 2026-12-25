/**
 * The MCP gateway: one endpoint (/mcp) through which an MCP client reaches every mini
 * app, so a member connects once instead of once per app.
 *
 * The gateway owns no tools of its own. Each mini app lists what the caller may do at
 * `GET /<slug>/api/actions` and runs one action at `POST /<slug>/api/actions/:name`
 * (the template's actions layer). The gateway:
 *
 *  - lists tools by asking every bound app for its manifest and naming each action
 *    `<slug>_<action>`;
 *  - calls a tool by forwarding the arguments to that app.
 *
 * It reaches apps through service bindings (`APP_<SLUG>`, see alchemy.run.ts and
 * wrangler.toml): a Worker can't fetch another Worker's route on its own domain.
 * Each forwarded request carries a one-minute session token minted for the member, as
 * the same cookie a browser would send, so the app verifies and authorizes the call
 * exactly as it does for its own UI — `ALLOWED_GROUPS`, admin-only actions and input
 * validation all stay in the app.
 *
 * Stateless: a fresh MCP server per request, no Durable Object and no storage.
 */
import { createMcpHandler, Server, type CallToolResult, type Tool } from '@modelcontextprotocol/server'
import { sessionCookieName, type MemberPrincipal } from '@console-and-mini-apps-template/auth'
import { publicOrigin } from './oidc'
import { signSession } from './session'
import type { Env } from './types'

const BINDING_PREFIX = 'APP_'
/** The minted session only has to outlive one fan-out to the apps. */
const FORWARD_SESSION_TTL_SECONDS = 60
const APP_TIMEOUT_MS = 10_000

interface MiniApp {
  slug: string
  service: Fetcher
}

/** What an app's GET /api/actions returns (templates/mini-app-starter, actions/manifest.ts). */
interface ActionManifest {
  app: string
  actions: Array<{
    name: string
    title: string
    description: string
    readOnly?: boolean
    inputSchema: Tool['inputSchema']
  }>
}

/** `APP_CHECK_IN` → `check-in`. Slugs are kebab-case, so the mapping is reversible. */
function boundApps(env: Env): MiniApp[] {
  return Object.entries(env as unknown as Record<string, unknown>)
    .filter(([key, value]) => key.startsWith(BINDING_PREFIX) && isFetcher(value))
    .map(([key, value]) => ({
      slug: key.slice(BINDING_PREFIX.length).toLowerCase().replaceAll('_', '-'),
      service: value as Fetcher,
    }))
    .sort((a, b) => a.slug.localeCompare(b.slug))
}

function isFetcher(value: unknown): value is Fetcher {
  return typeof value === 'object' && value !== null && typeof (value as Fetcher).fetch === 'function'
}

/** Calls the apps on behalf of one member, for the length of one MCP request. */
class AppCaller {
  private session?: Promise<string>

  constructor(
    private env: Env,
    private origin: string,
    private member: MemberPrincipal,
  ) {}

  /** Fetch a path under an app's /api, as the member. */
  async fetch(app: MiniApp, path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<Response> {
    this.session ??= signSession(this.env, this.member, FORWARD_SESSION_TTL_SECONDS)
    const url = new URL(`/${app.slug}/api/${path}`, this.origin)
    return app.service.fetch(url, {
      method: init.method,
      headers: {
        Cookie: `${sessionCookieName(url.protocol === 'https:')}=${await this.session}`,
        // State-changing requests must name their origin (sameOriginOnly() in the app).
        Origin: url.origin,
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(APP_TIMEOUT_MS),
    })
  }

  /** The app's tools for this member; none if they aren't allowed in or the app is down. */
  async tools(app: MiniApp): Promise<Tool[]> {
    try {
      const response = await this.fetch(app, 'actions', { method: 'GET' })
      if (!response.ok) {
        // 401/403: this member may not use the app. Anything else is the app's fault.
        if (response.status !== 401 && response.status !== 403) {
          console.error(`MCP: ${app.slug} answered ${response.status} to its action manifest`)
        }
        return []
      }
      const manifest = (await response.json()) as ActionManifest
      return manifest.actions.map((action) => ({
        name: `${app.slug}_${action.name}`,
        title: action.title,
        description: `[${app.slug}] ${action.description}`,
        inputSchema: action.inputSchema,
        annotations: { readOnlyHint: action.readOnly === true },
      }))
    } catch (err) {
      // Not deployed, not running in dev, or timed out: the other apps still work.
      console.error(`MCP: could not list ${app.slug}'s actions:`, err)
      return []
    }
  }

  async call(app: MiniApp, action: string, input: unknown): Promise<CallToolResult> {
    let response: Response
    try {
      response = await this.fetch(app, `actions/${encodeURIComponent(action)}`, {
        method: 'POST',
        body: input ?? {},
      })
    } catch (err) {
      console.error(`MCP: ${app.slug} did not answer:`, err)
      return toolError(`The ${app.slug} app is not available right now.`)
    }
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null
    if (!response.ok || body === null) {
      if (typeof body?.error === 'string') return toolError(body.error)
      return toolError(
        response.status >= 500
          ? `The ${app.slug} app is not available right now.`
          : `Request failed (${response.status})`,
      )
    }
    return { content: [{ type: 'text', text: JSON.stringify(body) }], structuredContent: body }
  }
}

function toolError(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

/** Per-request inputs, handed to the server factory through the handler's authInfo. */
interface GatewayContext {
  env: Env
  origin: string
  member: MemberPrincipal
}

function buildServer({ env, origin, member }: GatewayContext): Server {
  const apps = boundApps(env)
  const caller = new AppCaller(env, origin, member)
  const server = new Server(
    { name: 'mini-apps', version: '1.0.0' },
    {
      capabilities: { tools: {} },
      instructions:
        'Tools are the actions of the mini apps on this site, named <app>_<action>. ' +
        `They run as the signed-in member (${member.name}), with that member's permissions.`,
    },
  )

  server.setRequestHandler('tools/list', async () => ({
    tools: (await Promise.all(apps.map((app) => caller.tools(app)))).flat(),
  }))

  server.setRequestHandler('tools/call', async (request) => {
    const { name, arguments: input } = request.params
    // Slugs never contain "_", so the first one separates the app from its action.
    const split = name.indexOf('_')
    const app = split > 0 ? apps.find((candidate) => candidate.slug === name.slice(0, split)) : undefined
    if (!app) return toolError(`Unknown tool: ${name}`)
    return caller.call(app, name.slice(split + 1), input)
  })

  return server
}

const handler = createMcpHandler((ctx) => buildServer(ctx.authInfo?.extra?.gateway as GatewayContext))

/** Serve one MCP request for a member who has already been authenticated (mcp-auth.ts). */
export function serveMcp(
  c: { env: Env; req: { url: string; raw: Request } },
  member: MemberPrincipal,
  token: string,
): Promise<Response> {
  const gateway: GatewayContext = { env: c.env, origin: publicOrigin(c), member }
  return handler.fetch(c.req.raw, {
    authInfo: { token, clientId: 'mcp-client', scopes: [], extra: { gateway } },
  })
}
