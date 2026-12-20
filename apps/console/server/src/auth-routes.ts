/**
 * Sign-in for the whole domain, mounted at /api/auth.
 *
 * The console is the only OpenID Connect client of Pocket ID. A member signs in once
 * here; the console then sets two cookies:
 *
 *  - the session: a 15-minute signed token at `Path=/`, sent to every mini app on the
 *    origin and verified by each of them (packages/auth);
 *  - the refresh token from Pocket ID at `Path=/api/auth`, so only these routes see it.
 *
 * `POST /refresh` trades the refresh token for fresh claims and re-mints the session,
 * which is how a group change in Pocket ID reaches the apps.
 */
import { Hono } from 'hono'
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import * as oauth from 'oauth4webapi'
import {
  hasGroup,
  sessionCookieName,
  type MemberPrincipal,
} from '@console-and-mini-apps-template/auth'
import { adminGroup, isSecureRequest, type AppEnv } from './auth'
import { discover, fakeLoginEnabled, isLocalDev, memberFromClaims, oidcConfig, publicOrigin } from './oidc'
import { signSession, SESSION_TTL_SECONDS } from './session'

type Ctx = Context<AppEnv>

const AUTH_PATH = '/api/auth'
const SCOPES = 'openid profile email groups offline_access'
/** Matches Pocket ID's default refresh-token lifetime (30 days of inactivity). */
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60
/** How long a member has to finish signing in at Pocket ID. */
const LOGIN_TTL_SECONDS = 10 * 60

/* ---------------------------------------------------------------------------
 * Cookies
 * ------------------------------------------------------------------------- */

/** `__Secure-` needs HTTPS; `__Host-` can't be used here because the path isn't `/`. */
const refreshCookieName = (secure: boolean) => (secure ? '__Secure-refresh' : 'refresh')
const loginCookieName = (secure: boolean) => (secure ? '__Secure-login' : 'login')

async function setSessionCookie(c: Ctx, principal: MemberPrincipal, ttlSeconds = SESSION_TTL_SECONDS) {
  const secure = isSecureRequest(c)
  setCookie(c, sessionCookieName(secure), await signSession(c.env, principal, ttlSeconds), {
    path: '/',
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    maxAge: ttlSeconds,
  })
}

function setRefreshCookie(c: Ctx, refreshToken: string) {
  const secure = isSecureRequest(c)
  setCookie(c, refreshCookieName(secure), refreshToken, {
    path: AUTH_PATH,
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    maxAge: REFRESH_TTL_SECONDS,
  })
}

function clearAuthCookies(c: Ctx) {
  const secure = isSecureRequest(c)
  deleteCookie(c, sessionCookieName(secure), { path: '/', secure })
  deleteCookie(c, refreshCookieName(secure), { path: AUTH_PATH, secure })
}

/* ---------------------------------------------------------------------------
 * Helpers
 * ------------------------------------------------------------------------- */

/**
 * Where to send the browser after sign-in. Only ever a path on our own origin, so the
 * sign-in link can't be used to bounce someone to another site. In local dev each mini
 * app has its own localhost port, so an absolute localhost URL is allowed there.
 */
function safeReturnTo(c: Ctx, raw: string | undefined): string {
  if (!raw) return '/'
  if (raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\')) return raw
  try {
    const url = new URL(raw)
    if (url.origin === publicOrigin(c)) return url.pathname + url.search + url.hash
    if (isLocalDev(c.env) && url.protocol === 'http:' && url.hostname === 'localhost') {
      return url.href
    }
  } catch {
    // not a URL
  }
  return '/'
}

function errorPage(c: Ctx, status: 400 | 500 | 502, message: string) {
  const safe = message.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)
  return c.html(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<title>Sign-in failed</title>` +
      `<body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem">` +
      `<h1>Sign-in failed</h1><p>${safe}</p><p><a href="/">Back to the home page</a></p>`,
    status,
  )
}

/* ---------------------------------------------------------------------------
 * Routes
 * ------------------------------------------------------------------------- */

export const authRoutes = new Hono<AppEnv>()

/** GET /api/auth/me — who is signed in, for the client. Never errors when signed out. */
authRoutes.get('/me', (c) => {
  const principal = c.var.principal
  const isAdmin = hasGroup(principal, adminGroup(c.env))
  return c.json({
    user: principal,
    isAdmin,
    // Where operators manage members and groups.
    pocketIdUrl: isAdmin ? (c.env.POCKET_ID_ISSUER ?? null) : null,
  })
})

/** GET /api/auth/login?returnTo= — send the browser to Pocket ID to sign in. */
authRoutes.get('/login', async (c) => {
  const returnTo = safeReturnTo(c, c.req.query('returnTo'))
  const config = oidcConfig(c.env)

  if (!config) {
    if (fakeLoginEnabled(c.env)) {
      return c.redirect(`${AUTH_PATH}/dev-login?returnTo=${encodeURIComponent(returnTo)}`)
    }
    return errorPage(c, 500, 'Pocket ID is not configured for this site.')
  }

  let as: oauth.AuthorizationServer
  try {
    as = await discover(config)
  } catch (err) {
    console.error('Pocket ID discovery failed:', err)
    return errorPage(c, 502, 'Could not reach the sign-in service. Try again in a moment.')
  }
  if (!as.authorization_endpoint) {
    return errorPage(c, 502, 'The sign-in service has no authorization endpoint.')
  }

  const state = oauth.generateRandomState()
  const nonce = oauth.generateRandomNonce()
  const codeVerifier = oauth.generateRandomCodeVerifier()

  const secure = isSecureRequest(c)
  setCookie(c, loginCookieName(secure), JSON.stringify({ state, nonce, codeVerifier, returnTo }), {
    path: AUTH_PATH,
    httpOnly: true,
    secure,
    sameSite: 'Lax',
    maxAge: LOGIN_TTL_SECONDS,
  })

  const url = new URL(as.authorization_endpoint)
  url.searchParams.set('client_id', config.client.client_id)
  url.searchParams.set('redirect_uri', `${publicOrigin(c)}${AUTH_PATH}/callback`)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', SCOPES)
  url.searchParams.set('state', state)
  url.searchParams.set('nonce', nonce)
  url.searchParams.set('code_challenge', await oauth.calculatePKCECodeChallenge(codeVerifier))
  url.searchParams.set('code_challenge_method', 'S256')
  return c.redirect(url.href)
})

/** GET /api/auth/callback — Pocket ID sends the browser back here with a code. */
authRoutes.get('/callback', async (c) => {
  const config = oidcConfig(c.env)
  if (!config) return errorPage(c, 500, 'Pocket ID is not configured for this site.')

  const secure = isSecureRequest(c)
  const rawLogin = getCookie(c, loginCookieName(secure))
  deleteCookie(c, loginCookieName(secure), { path: AUTH_PATH, secure })
  if (!rawLogin) {
    return errorPage(c, 400, 'This sign-in link has expired. Go back and sign in again.')
  }

  try {
    const login = JSON.parse(rawLogin) as {
      state: string
      nonce: string
      codeVerifier: string
      returnTo: string
    }
    const as = await discover(config)
    const params = oauth.validateAuthResponse(as, config.client, new URL(c.req.url), login.state)
    const response = await oauth.authorizationCodeGrantRequest(
      as,
      config.client,
      config.clientAuth,
      params,
      `${publicOrigin(c)}${AUTH_PATH}/callback`,
      login.codeVerifier,
      { [oauth.allowInsecureRequests]: config.insecure },
    )
    const result = await oauth.processAuthorizationCodeResponse(as, config.client, response, {
      expectedNonce: login.nonce,
      requireIdToken: true,
    })
    const claims = oauth.getValidatedIdTokenClaims(result)
    if (!claims) throw new Error('Pocket ID returned no ID token')

    await setSessionCookie(c, memberFromClaims(claims))
    if (result.refresh_token) setRefreshCookie(c, result.refresh_token)
    // Re-check returnTo: the cookie is ours, but validating twice costs nothing.
    return c.redirect(safeReturnTo(c, login.returnTo))
  } catch (err) {
    console.error('Sign-in callback failed:', err)
    const denied = err instanceof oauth.AuthorizationResponseError && err.error === 'access_denied'
    return errorPage(
      c,
      400,
      denied
        ? "You're not allowed to access this site. Ask an admin to add you to a group that can."
        : 'Something went wrong while signing you in. Go back and try again.',
    )
  }
})

/**
 * POST /api/auth/refresh — re-mint the session from Pocket ID's refresh token, picking
 * up the member's current groups. 401 means the member has to sign in again.
 */
authRoutes.post('/refresh', async (c) => {
  const config = oidcConfig(c.env)
  const refreshToken = getCookie(c, refreshCookieName(isSecureRequest(c)))
  if (!config || !refreshToken) return c.json({ error: 'Not signed in' }, 401)

  try {
    const as = await discover(config)
    const response = await oauth.refreshTokenGrantRequest(
      as,
      config.client,
      config.clientAuth,
      refreshToken,
      { [oauth.allowInsecureRequests]: config.insecure },
    )
    const result = await oauth.processRefreshTokenResponse(as, config.client, response)

    // Prefer the new ID token's claims; fall back to userinfo if none was issued.
    let claims: Record<string, unknown> | undefined = oauth.getValidatedIdTokenClaims(result)
    if (!claims) {
      const userinfo = await oauth.userInfoRequest(as, config.client, result.access_token, {
        [oauth.allowInsecureRequests]: config.insecure,
      })
      claims = await oauth.processUserInfoResponse(
        as,
        config.client,
        oauth.skipSubjectCheck,
        userinfo,
      )
    }

    const member = memberFromClaims(claims)
    await setSessionCookie(c, member)
    // Pocket ID rotates refresh tokens: keep the new one.
    if (result.refresh_token) setRefreshCookie(c, result.refresh_token)
    return c.json({ user: member })
  } catch (err) {
    // Rejected by Pocket ID (revoked, expired, user disabled): the session is over.
    if (err instanceof oauth.ResponseBodyError) {
      clearAuthCookies(c)
      return c.json({ error: 'Session ended' }, 401)
    }
    // Anything else (Pocket ID unreachable) is temporary: keep the refresh token.
    console.error('Session refresh failed:', err)
    return c.json({ error: 'Could not refresh the session' }, 503)
  }
})

/**
 * POST /api/auth/logout — end this site's session. It does not sign the member out of
 * Pocket ID itself, so signing in again is one click until that session ends too.
 */
authRoutes.post('/logout', (c) => {
  clearAuthCookies(c)
  return c.json({ success: true })
})

/**
 * GET /api/auth/dev-login — LOCAL DEV ONLY. Signs in a made-up member without Pocket ID.
 *
 *   ?groups=admins,family   groups to put in the session (default: the admin group)
 *   ?name=Ada               display name (default "Dev Member")
 *   ?ttl=30                 session lifetime in seconds (default 12 hours; there is no
 *                           refresh token, so a short ttl is how you test expiry)
 *   ?returnTo=/path
 *
 * Exists only when wrangler.toml sets DEV_FAKE_LOGIN — alchemy.run.ts never binds it.
 */
authRoutes.get('/dev-login', async (c) => {
  if (!fakeLoginEnabled(c.env)) return c.notFound()

  const { member, ttl } = devMember(c)
  clearAuthCookies(c)
  await setSessionCookie(c, member, ttl)
  return c.redirect(safeReturnTo(c, c.req.query('returnTo')))
})

/**
 * GET /api/auth/dev-token — LOCAL DEV ONLY. The same made-up member as dev-login
 * (`?name=&groups=&ttl=`), returned as `{ token }` instead of a cookie. The MCP gateway
 * accepts it as `Authorization: Bearer` in local dev, so /mcp can be tried with curl or
 * an MCP client without a Pocket ID.
 */
authRoutes.get('/dev-token', async (c) => {
  if (!fakeLoginEnabled(c.env)) return c.notFound()

  const { member, ttl } = devMember(c)
  return c.json({ token: await signSession(c.env, member, ttl), user: member })
})

/** The made-up member described by a dev route's query string. */
function devMember(c: Ctx): { member: MemberPrincipal; ttl: number } {
  const name = c.req.query('name') || 'Dev Member'
  const groupsParam = c.req.query('groups')
  const groups =
    groupsParam === undefined
      ? [adminGroup(c.env)]
      : groupsParam.split(',').map((group) => group.trim()).filter(Boolean)
  const ttl = Number(c.req.query('ttl')) || 12 * 60 * 60

  return {
    member: {
      kind: 'member',
      id: `dev-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name,
      email: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@dev.local`,
      groups,
    },
    ttl,
  }
}
