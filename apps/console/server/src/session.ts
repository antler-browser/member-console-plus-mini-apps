/**
 * Minting session tokens. Only the host console does this — it is the one Worker
 * holding the private key. Every app verifies with
 * `verifySession` from packages/auth.
 */
import { importJWK, SignJWT } from 'jose'
import {
  principalToClaims,
  sessionPublicJwk,
  SESSION_ALG,
  SESSION_TYP,
  type Principal,
} from '@console-and-mini-apps-template/auth'
import type { Env } from './types'

/**
 * How long a session token is valid. Short on purpose: group changes made in Pocket ID
 * reach the apps at the next refresh, so this is the longest a removed member keeps access.
 */
export const SESSION_TTL_SECONDS = 15 * 60

export async function signSession(
  env: Env,
  principal: Principal,
  ttlSeconds: number = SESSION_TTL_SECONDS,
): Promise<string> {
  const privateKey = env.SESSION_PRIVATE_KEY
  if (!privateKey) throw new Error('SESSION_PRIVATE_KEY is not set')
  const key = await importJWK(
    { ...sessionPublicJwk(env.SESSION_PUBLIC_KEY), d: privateKey },
    SESSION_ALG,
  )
  const now = Math.floor(Date.now() / 1000)
  return new SignJWT(principalToClaims(principal))
    .setProtectedHeader({ alg: SESSION_ALG, typ: SESSION_TYP })
    .setIssuedAt(now)
    .setExpirationTime(now + ttlSeconds)
    .sign(key)
}
