/**
 * Request authentication for this Worker.
 *
 * Members sign in once at the host console (Pocket ID behind it), which sets a session
 * cookie for the whole domain. The middleware that verifies it is the workspace's one
 * copy in packages/auth, shared with the console and every other app: `session()` puts
 * the caller on the context as `c.var.principal` (or null). This file adds what is
 * specific to this app: who administers it, and who may use it at all. Permissions come
 * from Pocket ID groups carried in the session — there is no admin flag in the database.
 */
import { hasGroup, type MemberPrincipal, type Principal } from '@starter/auth'
import { requireMember as requireSignedIn, type AuthVariables } from '@starter/auth/hono'
import { APP_SLUG } from './config'
import type { Env } from './types'

export { isAllowedOrigin, sameOriginOnly, session } from '@starter/auth/hono'

export type AppEnv = {
  Bindings: Env
  Variables: AuthVariables
}

/**
 * Groups whose members administer this app: its own `<slug>-admins` group, plus the
 * site-wide admin group. Create `<slug>-admins` in Pocket ID to delegate this app
 * without making someone an operator of everything.
 */
export function adminGroups(env: Env): string[] {
  return [`${APP_SLUG}-admins`, env.ADMIN_GROUP || 'admins']
}

export function isAdmin(env: Env, principal: Principal | null): boolean {
  return hasGroup(principal, ...adminGroups(env))
}

/**
 * The Pocket ID groups whose members may use this app (ALLOWED_GROUPS, comma-separated).
 * The list is exhaustive: admins get in only if their group is listed, and an empty
 * list lets nobody in.
 */
export function allowedGroups(env: Env): string[] {
  return (env.ALLOWED_GROUPS ?? '')
    .split(',')
    .map((group) => group.trim())
    .filter(Boolean)
}

/** May this member use the app? Only if they are in one of ALLOWED_GROUPS. */
function isAllowedIn(env: Env, principal: MemberPrincipal): boolean {
  return hasGroup(principal, ...allowedGroups(env))
}

/**
 * 401 unless the caller is a signed-in member; 403 unless they are in one of
 * ALLOWED_GROUPS. Sets `c.var.member`.
 */
export const requireMember = () =>
  requireSignedIn<Env>((member, env) => isAllowedIn(env, member) || "You don't have access to this app")

/**
 * 401 if signed out, 403 unless the member administers this app (see adminGroups).
 * Routes usually sit behind requireMember() too, so an admin also needs to be in one
 * of ALLOWED_GROUPS.
 */
export const requireAdmin = () =>
  requireSignedIn<Env>((member, env) => isAdmin(env, member) || 'Admin access required')
