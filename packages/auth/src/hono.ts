/**
 * Request authentication for a Worker on the shared domain, as Hono middleware.
 *
 * Members sign in once at the host console (Pocket ID behind it), which sets a session
 * cookie for the whole domain. `session()` verifies that cookie and puts the caller on
 * the context as `c.var.principal` (or null); `requireMember()` and `requireGroup()`
 * gate routes. Permissions come from Pocket ID groups carried in the session — there
 * is no admin flag in any database.
 */
import { getCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import {
  hasGroup,
  sessionCookieName,
  verifySession,
  SessionKeyError,
  type MemberPrincipal,
  type Principal,
} from './session.js'

/** Bindings every Worker that verifies sessions has. */
export type AuthBindings = {
  /** Ed25519 public key (base64url) that verifies the session cookie. */
  SESSION_PUBLIC_KEY: string
  /** The production origin. Bound only once it is a real domain; unset in dev. */
  ALLOWED_PRODUCTION_ORIGIN?: string
}

export type AuthVariables = {
  /** Who is calling, or null when there is no valid session. */
  principal: Principal | null
  /** Set by requireMember() / requireGroup(); only read it behind one of them. */
  member: MemberPrincipal
}

/** A Hono env with at least the auth bindings and variables. */
export type AuthEnv = { Bindings: AuthBindings; Variables: AuthVariables }

/** The parts of a Hono context the helpers below read. */
type RequestLike = { req: { url: string } }

/** Cookies get `Secure` (and the `__Host-` prefix) whenever the request is HTTPS. */
export function isSecureRequest(c: RequestLike): boolean {
  return new URL(c.req.url).protocol === 'https:'
}

/**
 * Is this `Origin` header one of ours? In production that is the configured origin (or
 * the Worker's own URL, e.g. workers.dev). In local dev each app runs on its own
 * localhost port behind Vite, so any localhost origin is accepted.
 */
export function isAllowedOrigin(origin: string, c: RequestLike & { env: AuthBindings }): boolean {
  if (origin === new URL(c.req.url).origin) return true
  if (c.env.ALLOWED_PRODUCTION_ORIGIN) return origin === c.env.ALLOWED_PRODUCTION_ORIGIN
  try {
    return new URL(origin).hostname === 'localhost'
  } catch {
    return false
  }
}

/**
 * The session is a cookie, which the browser attaches to requests from any site. So
 * every state-changing request must say where it came from and be from us. Browsers
 * always send `Origin` on POST/PUT/PATCH/DELETE; scripts (curl) must add it.
 */
export const sameOriginOnly = () =>
  createMiddleware<AuthEnv>(async (c, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      const origin = c.req.header('Origin')
      if (!origin || !isAllowedOrigin(origin, c)) {
        return c.json({ error: 'Cross-site request blocked' }, 403)
      }
    }
    await next()
  })

/**
 * Resolve the session cookie to `c.var.principal`. An expired or invalid session is
 * not an error (the caller is just signed out), but an unusable SESSION_PUBLIC_KEY is:
 * it throws SessionKeyError so the request answers 500 instead of looking signed out.
 */
export const session = () =>
  createMiddleware<AuthEnv>(async (c, next) => {
    let principal: Principal | null = null
    const token = getCookie(c, sessionCookieName(isSecureRequest(c)))
    if (token) {
      try {
        principal = await verifySession(token, c.env.SESSION_PUBLIC_KEY)
      } catch (err) {
        if (err instanceof SessionKeyError) throw err
        // Expired or invalid: treated as signed out. The client refreshes and retries.
      }
    }
    c.set('principal', principal)
    await next()
  })

/**
 * An extra condition on a signed-in member. Return true to let them through, or the
 * message for the 403 they get instead.
 */
export type MemberCheck<B extends AuthBindings = AuthBindings> = (
  member: MemberPrincipal,
  env: B,
) => true | string

/**
 * 401 unless the caller is a signed-in member; 403 with the check's message if a check
 * is given and it doesn't pass. Sets `c.var.member`.
 */
export const requireMember = <B extends AuthBindings = AuthBindings>(check?: MemberCheck<B>) =>
  createMiddleware<{ Bindings: B; Variables: AuthVariables }>(async (c, next) => {
    const principal = c.var.principal
    if (!principal || principal.kind !== 'member') {
      return c.json({ error: 'Not signed in' }, 401)
    }
    const verdict = check ? check(principal, c.env) : true
    if (verdict !== true) return c.json({ error: verdict }, 403)
    c.set('member', principal)
    await next()
  })

/** 401 if signed out, 403 unless the member is in one of the named groups. */
export const requireGroup = (...names: string[]) =>
  requireMember((member) => hasGroup(member, ...names) || 'Forbidden')
