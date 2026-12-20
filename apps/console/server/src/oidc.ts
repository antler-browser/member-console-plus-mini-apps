/**
 * Talking to Pocket ID: configuration, discovery, and turning its claims into a member.
 *
 * Shared by the sign-in routes (auth-routes.ts), which are an OpenID Connect client of
 * Pocket ID, and the MCP gateway's bearer check (mcp-auth.ts), which accepts access
 * tokens Pocket ID issued to MCP clients.
 */
import * as oauth from 'oauth4webapi'
import type { MemberPrincipal } from '@console-and-mini-apps-template/auth'
import type { Env } from './types'


/** Local dev (wrangler.toml sets DEV_PUBLIC_ORIGIN; production never does). */
export function isLocalDev(env: Env): boolean {
  return !!env.DEV_PUBLIC_ORIGIN && !env.ALLOWED_PRODUCTION_ORIGIN
}

/** The made-up-member sign-in is available only in local dev, and only when switched on. */
export function fakeLoginEnabled(env: Env): boolean {
  return isLocalDev(env) && env.DEV_FAKE_LOGIN === 'true'
}

/** The origin the browser sees. In dev the Worker sits behind Vite's proxy. */
export function publicOrigin(c: { env: Env; req: { url: string } }): string {
  return c.env.ALLOWED_PRODUCTION_ORIGIN ?? c.env.DEV_PUBLIC_ORIGIN ?? new URL(c.req.url).origin
}

export interface OidcConfig {
  issuer: URL
  client: oauth.Client
  clientAuth: oauth.ClientAuth
  /** Pocket ID on plain http://localhost needs oauth4webapi's HTTPS requirement lifted. */
  insecure: boolean
}

export function oidcConfig(env: Env): OidcConfig | null {
  const clientId = env.POCKET_ID_CLIENT_ID
  const clientSecret = env.POCKET_ID_CLIENT_SECRET
  if (!env.POCKET_ID_ISSUER || !clientId) return null

  const issuer = new URL(env.POCKET_ID_ISSUER)
  return {
    issuer,
    client: { client_id: clientId },
    // No secret means a public client, which Pocket ID allows with PKCE.
    clientAuth: clientSecret ? oauth.ClientSecretPost(clientSecret) : oauth.None(),
    insecure: issuer.protocol === 'http:' && issuer.hostname === 'localhost',
  }
}

/** Discovery documents, cached for the life of the isolate. */
const discoveryCache = new Map<string, Promise<oauth.AuthorizationServer>>()

export function discover(config: OidcConfig): Promise<oauth.AuthorizationServer> {
  const key = config.issuer.href
  let pending = discoveryCache.get(key)
  if (!pending) {
    pending = oauth
      .discoveryRequest(config.issuer, {
        algorithm: 'oidc',
        [oauth.allowInsecureRequests]: config.insecure,
      })
      .then((response) => oauth.processDiscoveryResponse(config.issuer, response))
    // Don't cache a failure (Pocket ID briefly down) for the isolate's lifetime.
    pending.catch(() => discoveryCache.delete(key))
    discoveryCache.set(key, pending)
  }
  return pending
}

/** Turn Pocket ID's claims (ID token or userinfo) into the member we put in the session. */
export function memberFromClaims(claims: Record<string, unknown>): MemberPrincipal {
  const str = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
  const sub = str(claims.sub)
  if (!sub) throw new Error('Pocket ID returned no subject')
  const groups = Array.isArray(claims.groups)
    ? claims.groups.filter((group): group is string => typeof group === 'string')
    : []
  return {
    kind: 'member',
    id: sub,
    name:
      str(claims.name) ??
      str(claims.display_name) ??
      str(claims.preferred_username) ??
      str(claims.email) ??
      'Member',
    email: str(claims.email),
    picture: str(claims.picture),
    groups,
  }
}
