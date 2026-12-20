/**
 * The actions layer: every operation on this app's data is defined ONCE here as an
 * `Action` and mounted as a REST route with `route()` (server/src/index.ts). Role
 * checks, input validation and the response shape live in the action, so a route can't
 * forget them — and a second surface (a cron job) can call `runAction` and behave
 * identically. Every registered action is also listed in the manifest (manifest.ts) and
 * runnable at POST /api/actions/:name, which is how the host console's MCP gateway
 * offers it as a tool: write `description` for a reader who has never seen the app.
 *
 * An action's `input` is a zod v4 object schema: the single source of validation for
 * whatever the route extracts from the request (JSON body, query string, path params).
 *
 * An action's return value IS the REST response body, so it must be a JSON object.
 */

import type * as z from 'zod/v4'
import type { MemberPrincipal } from '@starter/auth'
import type { Env } from '../types'
import type { Database } from '../db/client'
import { ForbiddenError, ValidationError } from '../errors'

export interface ActionContext {
  env: Env
  db: Database
  /** The signed-in member, already allowed into this app (requireMember()). */
  member: MemberPrincipal
  /** Does the member administer this app (see adminGroups in ../auth.ts)? */
  isAdmin: boolean
}

/**
 * Who may run the action:
 *  - `member`: every member allowed into the app
 *  - `admin`: only members who administer it
 */
export type ActionRole = 'member' | 'admin'

/** May this caller run an action with this role? */
export function canRun(role: ActionRole, ctx: Pick<ActionContext, 'isAdmin'>): boolean {
  return role === 'member' || ctx.isAdmin
}

export interface ActionDef<Input extends z.ZodObject, Output extends object> {
  /** Stable snake_case identifier (the gateway exposes it as the tool `<slug>_<name>`). */
  name: string
  /** Short human title. */
  title: string
  /** What the action does: mention units, defaults and side effects. */
  description: string
  role: ActionRole
  /**
   * Set to true when the action only reads data. Passed on to tool clients (the MCP
   * gateway), which may run read-only tools without asking the member first.
   */
  readOnly?: boolean
  input: Input
  run(ctx: ActionContext, input: z.output<Input>): Promise<Output>
}

export function defineAction<Input extends z.ZodObject, Output extends object>(
  def: ActionDef<Input, Output>,
): ActionDef<Input, Output> {
  return def
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyAction = ActionDef<z.ZodObject, any>

/**
 * Enforce the role, validate the raw input, run the action. Throws ForbiddenError (403)
 * for a role mismatch and ValidationError (400, the first zod issue's message) for bad
 * input; errorResponse() in index.ts maps both.
 */
export async function runAction<Input extends z.ZodObject, Output extends object>(
  action: ActionDef<Input, Output>,
  ctx: ActionContext,
  raw: unknown,
): Promise<Output> {
  if (!canRun(action.role, ctx)) throw new ForbiddenError('Admin access required')
  const parsed = action.input.safeParse(raw)
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid input')
  }
  return action.run(ctx, parsed.data as z.output<Input>)
}
