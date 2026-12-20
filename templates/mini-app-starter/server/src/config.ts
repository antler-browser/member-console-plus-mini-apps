/**
 * App identity constants. The slug decides the URL subpath the app is served under on
 * the shared domain and the name of its own admin group.
 * __SLUG__ is replaced with the app's slug by `pnpm new-app` at scaffold time.
 */

export const APP_SLUG = '__SLUG__'

/** URL prefix every route lives under (`/<slug>`). */
export const BASE_PATH = `/${APP_SLUG}`
