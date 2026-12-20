/**
 * The action registry: everything this app can do to its data. Adding an action =
 * write it in one of the modules, append it here, and add its REST route in
 * server/src/index.ts with `route()`. Everything in `actions` is also listed at
 * GET /api/actions and runnable at POST /api/actions/:name (the MCP gateway's way in).
 */

import { joinApp, leaveApp, listUsers, resetApp } from './users'

export { joinApp, leaveApp, listUsers, resetApp }
export { defineAction, runAction, canRun } from './types'
export { describeActions } from './manifest'
export type { ActionManifestEntry } from './manifest'
export type { ActionContext, ActionDef, ActionRole, AnyAction } from './types'

export const actions = [joinApp, leaveApp, listUsers, resetApp] as const
