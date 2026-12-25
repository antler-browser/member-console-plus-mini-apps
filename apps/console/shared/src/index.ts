/**
 * Types and constants the console's client and server both use.
 *
 * Deliberately **no registry** here: this package is bundled into the client, so
 * nothing that lists the apps belongs in it. The registry is `mini-apps.json`, read only
 * by the server, which sends each member just the apps they may use (GET /api/my-apps).
 *
 * Session verification and the `Principal` types are not here: every app on the domain
 * imports the one copy in `packages/auth`.
 */

/** Palette keys for a card's icon tile. The client maps each to Tailwind classes. */
export const APP_ACCENTS = ['slate', 'rose', 'emerald', 'sky', 'amber', 'violet'] as const
export type AppAccent = (typeof APP_ACCENTS)[number]

/** A row of `apps/console/mini-apps.json`: one mini app on the landing grid. */
export interface AppEntry {
  /** URL-safe identifier, also the base path segment (`/<slug>/`). */
  slug: string
  /** Display name shown on the card. */
  name: string
  /** One-line description shown on the card. */
  description: string
  /** Emoji or short glyph used as the card icon. */
  icon: string
  /** Palette key for the icon tile. */
  accent: AppAccent
  /**
   * Every Pocket ID group whose members see the app. Exhaustive: admins see it only if
   * their group is listed, and an empty list shows it to nobody. Match it to the app's
   * own ALLOWED_GROUPS: the app enforces access, this only decides who learns the app
   * exists.
   */
  groups: string[]
}

/** What GET /api/my-apps sends for one app: the card, without who may see it. */
export type AppSummary = Omit<AppEntry, 'groups'>

/** GET /api/my-apps */
export interface MyAppsResponse {
  apps: AppSummary[]
}
