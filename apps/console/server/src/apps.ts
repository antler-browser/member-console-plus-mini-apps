/**
 * The mini-app registry: `apps/console/mini-apps.json`, read only by the server.
 *
 * One row per mini app (card metadata + an optional `group`). The same file gives the
 * MCP gateway its service bindings (alchemy.run.ts reads the slugs), and `pnpm new-app`
 * appends a row. The client never receives this list: GET /api/my-apps sends each member
 * only the apps they may use, so nobody learns about an app they can't open.
 *
 * Visibility mirrors a mini app's own `isAllowedIn` (templates/mini-app-starter/
 * server/src/auth.ts): no `group` = every member; otherwise members of `group`,
 * `<slug>-admins` or the site admin group. It is visibility only — each app still
 * enforces access itself through its REQUIRED_GROUP.
 */
import { hasGroup, type Principal } from '@console-and-mini-apps-template/auth'
import { APP_ACCENTS, type AppEntry, type AppSummary } from '@console-and-mini-apps-template/console-shared'
import registry from '../../mini-apps.json'
import { adminGroup } from './auth'
import type { Env } from './types'

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Throws on a malformed row, so a bad edit fails the first request loudly, not silently. */
function parseRegistry(rows: unknown): AppEntry[] {
  if (!Array.isArray(rows)) throw new Error('mini-apps.json must be an array of apps')
  return rows.map((row, i) => {
    const where = `mini-apps.json[${i}]`
    if (typeof row !== 'object' || row === null) throw new Error(`${where}: not an object`)
    const { slug, name, description, icon, accent, group } = row as Record<string, unknown>
    if (typeof slug !== 'string' || !SLUG.test(slug)) throw new Error(`${where}: bad slug`)
    for (const [key, value] of Object.entries({ name, description, icon })) {
      if (typeof value !== 'string') throw new Error(`${where} (${slug}): ${key} must be a string`)
    }
    if (!(APP_ACCENTS as readonly unknown[]).includes(accent)) {
      throw new Error(`${where} (${slug}): accent must be one of ${APP_ACCENTS.join(', ')}`)
    }
    if (group !== undefined && (typeof group !== 'string' || group === '')) {
      throw new Error(`${where} (${slug}): group must be a non-empty string`)
    }
    return row as AppEntry
  })
}

let apps: AppEntry[] | undefined

/** Every registered app, in file order. */
export function listApps(): AppEntry[] {
  apps ??= parseRegistry(registry)
  return apps
}

/** May this caller see the app's card? */
function canSee(env: Env, principal: Principal | null, app: AppEntry): boolean {
  if (!principal || principal.kind !== 'member') return false
  if (!app.group) return true
  return hasGroup(principal, app.group, `${app.slug}-admins`, adminGroup(env))
}

/** The cards to show this caller, without the `group` that decided it. */
export function visibleApps(env: Env, principal: Principal | null): AppSummary[] {
  return listApps()
    .filter((app) => canSee(env, principal, app))
    .map(({ group: _group, ...summary }) => summary)
}
