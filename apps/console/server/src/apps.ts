/**
 * The mini-app registry: `apps/console/mini-apps.json`, read only by the server.
 *
 * One row per mini app (card metadata + the `groups` that may see it). The same file gives the
 * MCP gateway its service bindings (alchemy.run.ts reads the slugs), and `pnpm new-app`
 * appends a row. The client never receives this list: GET /api/my-apps sends each member
 * only the apps they may use, so nobody learns about an app they can't open.
 *
 * Visibility mirrors a mini app's own `isAllowedIn` (templates/mini-app-starter/
 * server/src/auth.ts): only members of one of the row's `groups` see the card. The
 * list is exhaustive — admins see it only if their group is listed, and an empty list
 * shows it to nobody. It is visibility only — each app still enforces access itself
 * through its ALLOWED_GROUPS, which `groups` should match.
 */
import { hasGroup, type Principal } from '@console-and-mini-apps-template/auth'
import { APP_ACCENTS, type AppEntry, type AppSummary } from '@console-and-mini-apps-template/console-shared'
import registry from '../../mini-apps.json'

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** Throws on a malformed row, so a bad edit fails the first request loudly, not silently. */
function parseRegistry(rows: unknown): AppEntry[] {
  if (!Array.isArray(rows)) throw new Error('mini-apps.json must be an array of apps')
  return rows.map((row, i) => {
    const where = `mini-apps.json[${i}]`
    if (typeof row !== 'object' || row === null) throw new Error(`${where}: not an object`)
    const { slug, name, description, icon, accent, group, groups } = row as Record<string, unknown>
    if (typeof slug !== 'string' || !SLUG.test(slug)) throw new Error(`${where}: bad slug`)
    for (const [key, value] of Object.entries({ name, description, icon })) {
      if (typeof value !== 'string') throw new Error(`${where} (${slug}): ${key} must be a string`)
    }
    if (!(APP_ACCENTS as readonly unknown[]).includes(accent)) {
      throw new Error(`${where} (${slug}): accent must be one of ${APP_ACCENTS.join(', ')}`)
    }
    if (group !== undefined) {
      throw new Error(`${where} (${slug}): "group" was replaced by "groups", an array of every group that may see the app`)
    }
    if (!Array.isArray(groups) || groups.some((name) => typeof name !== 'string' || name === '')) {
      throw new Error(`${where} (${slug}): groups must be an array of non-empty strings`)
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
function canSee(principal: Principal | null, app: AppEntry): boolean {
  return hasGroup(principal, ...app.groups)
}

/** The cards to show this caller, without the `groups` that decided it. */
export function visibleApps(principal: Principal | null): AppSummary[] {
  return listApps()
    .filter((app) => canSee(principal, app))
    .map(({ groups: _groups, ...summary }) => summary)
}
