/**
 * Session verification, shared by every Worker on the domain.
 *
 * The host console signs a short-lived session JWT (Ed25519) after a member signs in
 * with Pocket ID and sets it as a cookie at `Path=/`. Because every mini app is served
 * from the same origin, the browser sends that cookie to all of them, and each app
 * verifies it here with the PUBLIC key only — an app can check sessions but never
 * mint them.
 *
 * This is the one copy: the console and every mini app import it from this package.
 */
import { importJWK, jwtVerify, type JWTPayload } from 'jose'

/** Someone who signed in through Pocket ID. `id` is Pocket ID's `sub`. */
export interface MemberPrincipal {
  kind: 'member'
  id: string
  name: string
  email?: string
  picture?: string
  /** Pocket ID group names, as of the last sign-in or session refresh. */
  groups: string[]
}

/**
 * A stranger identified by a Local First Auth `did:key` (see jwt.ts). Nothing
 * produces guest sessions yet — the type exists so routes and schemas already
 * distinguish the two kinds of identity.
 */
export interface GuestPrincipal {
  kind: 'guest'
  id: string
}

export type Principal = MemberPrincipal | GuestPrincipal

/** JWT `typ` header of a session token; rejects any other JWT signed with the key. */
export const SESSION_TYP = 'session+jwt'
export const SESSION_ALG = 'EdDSA'

/**
 * Cookie carrying the session. Over HTTPS it uses the `__Host-` prefix, which browsers
 * only accept with `Secure; Path=/` and no `Domain` — so a sibling subdomain can't
 * overwrite it. Plain HTTP (local dev) can't use the prefix.
 */
export function sessionCookieName(secure: boolean): string {
  return secure ? '__Host-session' : 'session'
}

/** The public key is stored as the bare base64url `x` value of an Ed25519 JWK. */
export function sessionPublicJwk(publicKey: string) {
  return { kty: 'OKP', crv: 'Ed25519', x: publicKey }
}

/** Claims the console puts in a session token for a principal. */
export function principalToClaims(principal: Principal): JWTPayload {
  if (principal.kind === 'guest') return { sub: principal.id, kind: 'guest' }
  return {
    sub: principal.id,
    kind: 'member',
    name: principal.name,
    email: principal.email,
    picture: principal.picture,
    groups: principal.groups,
  }
}

function principalFromClaims(claims: JWTPayload): Principal {
  const { sub, kind } = claims
  if (typeof sub !== 'string' || !sub) throw new Error('Session has no subject')
  if (kind === 'guest') return { kind: 'guest', id: sub }
  if (kind !== 'member') throw new Error('Session has an unknown kind')

  const str = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
  const groups = Array.isArray(claims.groups)
    ? claims.groups.filter((group): group is string => typeof group === 'string')
    : []
  return {
    kind: 'member',
    id: sub,
    name: str(claims.name) ?? 'Member',
    email: str(claims.email),
    picture: str(claims.picture),
    groups,
  }
}

/**
 * The verifying key itself is unusable (unset or malformed SESSION_PUBLIC_KEY). This is
 * a server misconfiguration, not a bad session: callers must answer 500, never treat the
 * caller as signed out.
 */
export class SessionKeyError extends Error {}

/**
 * Verify a session token's signature, type and expiry, and return who it is for.
 * Throws if the token is missing, tampered with, expired, or not a session token
 * (and SessionKeyError if the public key can't be used at all).
 */
export async function verifySession(token: string, publicKey: string): Promise<Principal> {
  let key: Awaited<ReturnType<typeof importJWK>>
  try {
    if (!publicKey) throw new Error('it is empty')
    key = await importJWK(sessionPublicJwk(publicKey), SESSION_ALG)
  } catch (err) {
    throw new SessionKeyError(`SESSION_PUBLIC_KEY is not usable: ${(err as Error).message}`)
  }
  const { payload } = await jwtVerify(token, key, {
    algorithms: [SESSION_ALG],
    typ: SESSION_TYP,
    requiredClaims: ['exp'],
  })
  return principalFromClaims(payload)
}

/** True for a member who is in at least one of the named groups. Guests have none. */
export function hasGroup(principal: Principal | null | undefined, ...names: string[]): boolean {
  if (!principal || principal.kind !== 'member') return false
  return names.some((name) => principal.groups.includes(name))
}
