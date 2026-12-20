/**
 * Calling this app's API, and the host console's sign-in routes.
 *
 * Auth is a cookie set by the host console for the whole domain, so requests need no
 * token — the browser attaches it. The session lasts 15 minutes; when the API answers
 * 401 we ask the host to renew it (POST /api/auth/refresh) and retry once.
 */

/** The host console's sign-in routes live at the root of the domain, outside /<slug>/. */
const AUTH = '/api/auth'

let refreshing: Promise<boolean> | null = null

/** Renew the session. Concurrent callers share one request (refresh tokens are single-use). */
function refreshSession(): Promise<boolean> {
  refreshing ??= fetch(`${AUTH}/refresh`, { method: 'POST' })
    .then((response) => response.ok)
    .catch(() => false)
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

/** fetch() for this app's API: `apiFetch('users')` requests `/<slug>/api/users`. */
export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  const url = `${import.meta.env.BASE_URL}api/${path}`
  const response = await fetch(url, init)
  if (response.status !== 401) return response
  return (await refreshSession()) ? fetch(url, init) : response
}

/** Send the browser to sign in, coming back to the current page afterwards. */
export function signIn(): void {
  window.location.assign(`${AUTH}/login?returnTo=${encodeURIComponent(window.location.href)}`)
}

/** End the session on this site (all apps on the domain share it). */
export async function signOut(): Promise<void> {
  await fetch(`${AUTH}/logout`, { method: 'POST' })
}
