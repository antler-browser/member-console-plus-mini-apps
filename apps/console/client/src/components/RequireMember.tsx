/**
 * Members-only gate for the whole console.
 *
 * Every route (landing grid, Settings, 404) renders inside this component, so nothing
 * is shown until the caller is signed in: a signed-out visitor sees only a sign-in
 * screen, with no hint of which apps exist. Once signed in, the gate asks the host for
 * the apps this member may use (GET /api/my-apps) and hands them to the routes through
 * `useAccess()`.
 *
 * Who may sign in at all is decided by Pocket ID (the groups allowed on the console's
 * OIDC client): someone outside them never gets a session and stays on this screen.
 * Visibility only — every app still enforces access itself.
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { AppSummary, MyAppsResponse } from '@console-and-mini-apps-template/console-shared'
import { useSession } from '../lib/session'

export interface Access {
  /** The mini apps this member may see, in registry order. */
  apps: AppSummary[]
}

type AppsState = { kind: 'loading' } | { kind: 'error'; message: string } | ({ kind: 'ok' } & Access)

const AccessContext = createContext<Access | null>(null)

/** The gate's verdict for the current member. Only available to routes rendered behind it. */
export function useAccess(): Access {
  const access = useContext(AccessContext)
  if (!access) throw new Error('useAccess() must be used inside <RequireMember>')
  return access
}

async function fetchMyApps(): Promise<Response> {
  const response = await fetch('/api/my-apps')
  if (response.status !== 401) return response
  // The 15-minute session lapsed since the page loaded: renew it once and ask again.
  const refreshed = await fetch('/api/auth/refresh', { method: 'POST' })
  return refreshed.ok ? fetch('/api/my-apps') : response
}

async function loadMyApps(): Promise<AppsState> {
  try {
    const response = await fetchMyApps()
    if (response.status === 401) {
      return { kind: 'error', message: 'Your session has ended. Sign in again to continue.' }
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null
      return { kind: 'error', message: body?.error ?? `Couldn't load your apps (HTTP ${response.status}).` }
    }
    const { apps } = (await response.json()) as MyAppsResponse
    return { kind: 'ok', apps: Array.isArray(apps) ? apps : [] }
  } catch (err) {
    return { kind: 'error', message: err instanceof Error ? err.message : String(err) }
  }
}

export function RequireMember({ children }: { children: ReactNode }) {
  const { user, loading, signIn } = useSession()
  const [apps, setApps] = useState<AppsState>({ kind: 'loading' })
  const userId = user?.id ?? null

  const load = useCallback(async () => {
    setApps({ kind: 'loading' })
    setApps(await loadMyApps())
  }, [])

  // Load the member's apps whenever who is signed in changes.
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setApps({ kind: 'loading' })
    loadMyApps().then((result) => {
      if (!cancelled) setApps(result)
    })
    return () => {
      cancelled = true
    }
  }, [userId])

  if (loading || (user && apps.kind === 'loading')) {
    return (
      <div className="w-full max-w-5xl mx-auto px-4 py-12 sm:py-16 text-center text-sm text-gray-400">
        Loading…
      </div>
    )
  }

  if (!user) return <SignInScreen onSignIn={signIn} />

  if (apps.kind === 'error') {
    return (
      <GateScreen title="Something went wrong">
        <p>{apps.message}</p>
        <div className="mt-6 flex justify-center gap-3">
          <button onClick={() => void load()} className="btn-primary px-6 py-2.5">
            Try again
          </button>
          <button
            onClick={signIn}
            className="rounded-full px-5 py-2.5 text-sm font-semibold text-gray-600 hover:bg-gray-100"
          >
            Sign in again
          </button>
        </div>
      </GateScreen>
    )
  }

  if (apps.kind !== 'ok') return null

  return <AccessContext.Provider value={{ apps: apps.apps }}>{children}</AccessContext.Provider>
}

/** What a signed-out visitor sees: the site's name and a way in, nothing else. */
function SignInScreen({ onSignIn }: { onSignIn: () => void }) {
  return (
    <GateScreen title="Welcome to Console And Mini Apps Template">
      <p>This site is for members only. Sign in to see your apps.</p>
      <button onClick={onSignIn} className="btn-primary mt-6 px-6 py-2.5">
        Sign in
      </button>
    </GateScreen>
  )
}

function GateScreen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="w-full max-w-lg mx-auto px-4 py-16 sm:py-24 text-center">
      <div className="card p-10">
        <p className="text-4xl" aria-hidden="true">
          🔒
        </p>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-gray-900">{title}</h1>
        <div className="mt-3 text-sm text-gray-500">{children}</div>
      </div>
    </div>
  )
}
