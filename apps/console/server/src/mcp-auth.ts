/**
 * Who is calling the MCP gateway (/mcp).
 *
 * MCP clients (chat apps, coding agents) can't use the session cookie, so they sign the
 * member in at Pocket ID themselves (OAuth 2.1 + PKCE) and send the access token as
 * `Authorization: Bearer`. Pocket ID is the authorization server; this Worker is only
 * the protected resource: it publishes where to sign in (RFC 9728 metadata) and checks
 * each token:
 *
 *  1. signature, issuer, expiry and type, against Pocket ID's published keys;
 *  2. audience: the token must have been issued FOR this gateway (the client asked for
 *     `resource=<origin>/mcp`, which Pocket ID honours for a registered API), so a
 *     token minted for some other app on the same Pocket ID is refused;
 *  3. the member's current name and groups, from Pocket ID's userinfo endpoint (access
 *     tokens don't carry groups). Cached for a minute, so a group change reaches MCP
 *     clients about as fast as it reaches the browser.
 *
 * The cookie is never read here: /mcp is bearer-only.
 */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import * as oauth from 'oauth4webapi'
import { verifySession, type MemberPrincipal } from '@console-and-mini-apps-template/auth'
import { discover, fakeLoginEnabled, memberFromClaims, oidcConfig, publicOrigin } from './oidc'
import type { Env } from './types'

export const MCP_PATH = '/mcp'
/** RFC 9728: the metadata for `<origin>/mcp` lives at this path. */
export const RESOURCE_METADATA_PATH = `/.well-known/oauth-protected-resource${MCP_PATH}`

/** What an MCP client asks Pocket ID for: who the member is and which groups they're in. */
const SCOPES = ['openid', 'profile', 'email', 'groups']
const USERINFO_TTL_MS = 60_000
const USERINFO_CACHE_MAX = 500

type RequestLike = { env: Env; req: { url: string } }

/** The gateway's identifier: the URL members type into their MCP client. */
export function mcpResource(c: RequestLike): string {
  return `${publicOrigin(c)}${MCP_PATH}`
}

/** RFC 9728 protected resource metadata, or null while Pocket ID isn't configured. */
export function resourceMetadata(c: RequestLike) {
  if (!c.env.POCKET_ID_ISSUER) return null
  return {
    resource: mcpResource(c),
    authorization_servers: [c.env.POCKET_ID_ISSUER.replace(/\/$/, '')],
    scopes_supported: SCOPES,
    bearer_methods_supported: ['header'],
  }
}

/** 401 that tells the client where to find the sign-in details. */
function challenge(c: RequestLike, error?: { code: string; description: string }): Response {
  const params = [
    `resource_metadata="${publicOrigin(c)}${RESOURCE_METADATA_PATH}"`,
    `scope="${SCOPES.join(' ')}"`,
  ]
  if (error) params.push(`error="${error.code}"`, `error_description="${error.description}"`)
  return Response.json(
    { error: error?.description ?? 'Sign in to use this MCP server' },
    { status: 401, headers: { 'WWW-Authenticate': `Bearer ${params.join(', ')}` } },
  )
}

const invalidToken = (c: RequestLike, description: string) =>
  challenge(c, { code: 'invalid_token', description })

/** Key sets and resolved members, cached for the life of the isolate. */
const jwksCache = new Map<string, JWTVerifyGetKey>()
const memberCache = new Map<string, { member: MemberPrincipal; until: number }>()

function remember(key: string, member: MemberPrincipal) {
  if (memberCache.size >= USERINFO_CACHE_MAX) {
    const oldest = memberCache.keys().next().value
    if (oldest !== undefined) memberCache.delete(oldest)
  }
  memberCache.set(key, { member, until: Date.now() + USERINFO_TTL_MS })
}

/** Audiences we accept: this gateway, plus any explicitly allowed Pocket ID client IDs. */
function acceptedAudiences(c: RequestLike): string[] {
  const clientIds = (c.env.MCP_CLIENT_IDS ?? '').split(',').map((id) => id.trim()).filter(Boolean)
  return [mcpResource(c), ...clientIds]
}

/**
 * Resolve the bearer token to a member, or return the response to send instead
 * (401 with a sign-in challenge, 404 when the gateway isn't available, 503 when
 * Pocket ID can't be reached).
 */
export async function authenticateMcp(
  c: RequestLike & { req: { header(name: string): string | undefined } },
): Promise<MemberPrincipal | Response> {
  const header = c.req.header('Authorization') ?? ''
  const token = /^Bearer\s+(\S+)$/i.exec(header)?.[1]

  // LOCAL DEV ONLY: with the made-up sign-in on, a console session token is accepted
  // as the bearer (get one from /api/auth/dev-token), so the gateway can be tried
  // without a Pocket ID. Production never sets DEV_FAKE_LOGIN.
  if (token && fakeLoginEnabled(c.env)) {
    try {
      const principal = await verifySession(token, c.env.SESSION_PUBLIC_KEY)
      if (principal.kind === 'member') return principal
    } catch {
      // Not a dev session token: fall through to Pocket ID.
    }
  }

  const config = oidcConfig(c.env)
  if (!config) {
    // No Pocket ID client: only the dev token above can sign anyone in.
    if (!fakeLoginEnabled(c.env)) {
      return Response.json({ error: 'The MCP gateway needs Pocket ID to be configured' }, { status: 404 })
    }
    return token ? invalidToken(c, 'Not a valid dev token (see /api/auth/dev-token)') : challenge(c)
  }
  if (!token) return challenge(c)

  let as: oauth.AuthorizationServer
  try {
    as = await discover(config)
  } catch (err) {
    console.error('Pocket ID discovery failed:', err)
    return Response.json({ error: 'Could not reach the sign-in service' }, { status: 503 })
  }
  if (!as.jwks_uri) return Response.json({ error: 'The sign-in service publishes no keys' }, { status: 503 })

  let jwks = jwksCache.get(as.jwks_uri)
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(as.jwks_uri))
    jwksCache.set(as.jwks_uri, jwks)
  }

  let claims: { sub?: string; jti?: string; exp?: number; client_id?: unknown }
  try {
    const verified = await jwtVerify(token, jwks, {
      issuer: as.issuer,
      audience: acceptedAudiences(c),
      typ: 'at+jwt',
      requiredClaims: ['sub', 'exp'],
    })
    claims = verified.payload
  } catch {
    return invalidToken(c, 'The access token is invalid, expired, or was not issued for this server')
  }

  const cacheKey = claims.jti ?? token
  const cached = memberCache.get(cacheKey)
  if (cached && cached.until > Date.now()) return cached.member

  try {
    const client: oauth.Client = {
      client_id: typeof claims.client_id === 'string' ? claims.client_id : config.client.client_id,
    }
    const options = { [oauth.allowInsecureRequests]: config.insecure }
    const response = await oauth.userInfoRequest(as, client, token, options)
    const userinfo = await oauth.processUserInfoResponse(as, client, claims.sub!, response)
    const member = memberFromClaims(userinfo)
    remember(cacheKey, member)
    return member
  } catch (err) {
    // Pocket ID refused the token (revoked, member disabled or removed).
    if (err instanceof oauth.WWWAuthenticateChallengeError || err instanceof oauth.ResponseBodyError) {
      memberCache.delete(cacheKey)
      return invalidToken(c, 'The sign-in service no longer accepts this access token')
    }
    console.error('MCP userinfo lookup failed:', err)
    return Response.json({ error: 'Could not reach the sign-in service' }, { status: 503 })
  }
}
