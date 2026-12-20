/**
 * The signed-in member, for the console's own pages.
 *
 * Sign-in is a full-page trip to Pocket ID via the host's /api/auth/login; the result
 * is a cookie, so there is nothing to store here — we just ask /api/auth/me who we are.
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { MemberPrincipal } from '@console-and-mini-apps-template/auth'

interface Me {
  user: MemberPrincipal | null
  /** In the site's admin group (ADMIN_GROUP). */
  isAdmin: boolean
  /** Pocket ID's address, given to admins so they can manage members and groups. */
  pocketIdUrl: string | null
}

interface SessionContextType extends Me {
  loading: boolean
  signIn: () => void
  signOut: () => Promise<void>
}

const SIGNED_OUT: Me = { user: null, isAdmin: false, pocketIdUrl: null }

async function fetchMe(): Promise<Me> {
  const response = await fetch('/api/auth/me')
  if (!response.ok) return SIGNED_OUT
  return (await response.json()) as Me
}

/** Who is signed in. If the 15-minute session lapsed, renew it once and ask again. */
async function loadSession(): Promise<Me> {
  const me = await fetchMe()
  if (me.user) return me
  const refreshed = await fetch('/api/auth/refresh', { method: 'POST' })
  return refreshed.ok ? fetchMe() : SIGNED_OUT
}

const SessionContext = createContext<SessionContextType | undefined>(undefined)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me>(SIGNED_OUT)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    loadSession()
      .catch(() => SIGNED_OUT)
      .then((result) => {
        if (cancelled) return
        setMe(result)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const signIn = useCallback(() => {
    const returnTo = window.location.pathname + window.location.search
    window.location.assign(`/api/auth/login?returnTo=${encodeURIComponent(returnTo)}`)
  }, [])

  const signOut = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' })
    setMe(SIGNED_OUT)
  }, [])

  return (
    <SessionContext.Provider value={{ ...me, loading, signIn, signOut }}>
      {children}
    </SessionContext.Provider>
  )
}

export function useSession() {
  const context = useContext(SessionContext)
  if (context === undefined) {
    throw new Error('useSession must be used within a SessionProvider')
  }
  return context
}
