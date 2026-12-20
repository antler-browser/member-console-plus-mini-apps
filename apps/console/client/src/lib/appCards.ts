/**
 * Landing-grid card shapes.
 *
 * Mini-app cards are built from what GET /api/my-apps returns (`AppSummary`: the apps
 * this member may use). There is no client-side registry — the server decides what the
 * browser learns about (registry: `apps/console/mini-apps.json`). Only host-internal
 * cards (Settings) are defined here.
 */
import type { AppAccent, AppSummary } from '@console-and-mini-apps-template/console-shared'

/**
 * Accent key → Tailwind gradient. Kept as literal class strings in source so Tailwind
 * emits them; the registry only stores the key. Unknown keys fall back to `slate`.
 */
const ACCENT_CLASSES: Record<AppAccent, string> = {
  slate: 'from-slate-400 to-slate-300',
  rose: 'from-rose-400 to-orange-300',
  emerald: 'from-emerald-400 to-teal-300',
  sky: 'from-sky-400 to-indigo-300',
  amber: 'from-amber-400 to-yellow-300',
  violet: 'from-violet-400 to-fuchsia-300',
}

export function accentClasses(accent: string): string {
  return (ACCENT_CLASSES as Record<string, string>)[accent] ?? ACCENT_CLASSES.slate
}

export interface AppCard {
  /** URL-safe identifier, also the base path segment (e.g. "guestbook"). */
  slug: string
  /** Display name shown on the card. */
  name: string
  /** One-line description shown on the card. */
  description: string
  /** Absolute path this card links to. Mini apps use `/<slug>/` (trailing slash). */
  path: string
  /** Emoji or short glyph used as the card icon. */
  icon: string
  /** Tailwind gradient classes for the card's icon tile accent. */
  accent: string
  /**
   * When true, this card is a route served by the host itself (e.g. /settings),
   * so it links via client-side routing instead of a cross-document navigation.
   */
  internal?: boolean
}

/** Always appended to the grid so every member can reach their account. */
export const settingsCard: AppCard = {
  slug: 'settings',
  name: 'Settings',
  description: 'Your account and sign-in.',
  path: '/settings',
  icon: '⚙️',
  accent: ACCENT_CLASSES.slate,
  internal: true,
}

/**
 * Grid card for a mini app. The path is `/<slug>/` — a real cross-document link with a
 * trailing slash, since child Workers only claim `/<slug>/*` and the bare `/<slug>`
 * path falls through to the host.
 */
export function cardForApp(app: AppSummary): AppCard {
  return {
    slug: app.slug,
    name: app.name,
    description: app.description,
    path: `/${app.slug}/`,
    icon: app.icon,
    accent: accentClasses(app.accent),
  }
}
