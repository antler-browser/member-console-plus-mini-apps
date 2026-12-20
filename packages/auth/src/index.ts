/**
 * Session verification shared by the host console and every mini app. No Hono here, so
 * clients can import the types; the middleware is in `./hono`.
 */
export {
  verifySession,
  hasGroup,
  sessionCookieName,
  sessionPublicJwk,
  principalToClaims,
  SessionKeyError,
  SESSION_TYP,
  SESSION_ALG,
  type Principal,
  type MemberPrincipal,
  type GuestPrincipal,
} from './session.js'
// Not wired into any route yet: the verifier for the planned Local First Auth guest path.
export { decodeAndVerifyJWT, type LocalFirstAuthJWTPayload } from './jwt.js'
