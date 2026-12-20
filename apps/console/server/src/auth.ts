/**
 * Request authentication for this Worker.
 *
 * The middleware (`session()`, `sameOriginOnly()`, `requireMember()`, `requireGroup()`)
 * is the workspace's one copy in packages/auth, shared with every mini app; this file
 * only adds what is specific to the console. Permissions come from Pocket ID groups
 * carried in the session — there is no admin flag in any database.
 */
import type { AuthVariables } from '@console-and-mini-apps-template/auth/hono'
import type { Env } from './types'

export {
  isAllowedOrigin,
  isSecureRequest,
  requireGroup,
  requireMember,
  sameOriginOnly,
  session,
} from '@console-and-mini-apps-template/auth/hono'

export type AppEnv = {
  Bindings: Env
  Variables: AuthVariables
}

/** Members of this Pocket ID group are operators of the whole site. */
export function adminGroup(env: Env): string {
  return env.ADMIN_GROUP || 'admins'
}
