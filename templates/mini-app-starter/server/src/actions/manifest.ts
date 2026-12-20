/**
 * The action manifest: a machine-readable list of what a caller may do in this app.
 *
 * Served at GET /api/actions (server/src/index.ts). The host console's MCP gateway
 * reads it to offer every action as a tool, and runs one with POST /api/actions/:name.
 * Only actions the caller's role allows are listed, so a member never sees admin tools.
 */

import * as z from 'zod/v4'
import { canRun, type ActionContext, type AnyAction } from './types'

export interface ActionManifestEntry {
  name: string
  title: string
  description: string
  /** True when the action only reads data. */
  readOnly: boolean
  /** JSON Schema of the action's input object, generated from its zod schema. */
  inputSchema: Record<string, unknown>
}

export function describeActions(
  actions: readonly AnyAction[],
  ctx: Pick<ActionContext, 'isAdmin'>,
): ActionManifestEntry[] {
  return actions
    .filter((action) => canRun(action.role, ctx))
    .map((action) => ({
      name: action.name,
      title: action.title,
      description: action.description,
      readOnly: action.readOnly ?? false,
      inputSchema: z.toJSONSchema(action.input) as Record<string, unknown>,
    }))
}
