import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react'
import { useWebSockets } from './useWebSockets'
import { apiFetch, signIn, signOut as endSession } from '../lib/api'

/** The signed-in member's row in this app, plus whether they administer it. */
export interface User {
  id: string
  name: string | null
  avatar: string | null
  isAdmin: boolean
}

/** A listener for the app's WebSocket broadcasts: the message's `type` and `data`. */
export type AppEventListener = (type: string, data: unknown) => void

interface SessionContextType {
  /** The member's row in this app; null if signed out, or removed by an admin reset. */
  user: User | null
  /** A member is signed in (whether or not they currently have a row). */
  signedIn: boolean
  loading: boolean
  error: string | null
  /** Signed in, but not in the group this app requires. */
  forbidden: boolean
  resetMessage: string | null
  setResetMessage: (message: string | null) => void
  /** Add the signed-in member to the app (done automatically on load). */
  join: () => Promise<void>
  signIn: () => void
  signOut: () => Promise<void>
  /**
   * Subscribe to the app's WebSocket broadcasts (every message type, 'reset' included).
   * Returns unsubscribe, so it can be returned from a useEffect.
   */
  subscribeToEvents: (listener: AppEventListener) => () => void
}

const SessionContext = createContext<SessionContextType | undefined>(undefined)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [signedIn, setSignedIn] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [forbidden, setForbidden] = useState(false)

  const [resetMessage, setResetMessage] = useState<string | null>(null)

  // Small event bus so screens can react to broadcasts without their own sockets
  const listenersRef = useRef<Set<AppEventListener>>(new Set())
  const subscribeToEvents = useCallback((listener: AppEventListener) => {
    listenersRef.current.add(listener)
    return () => {
      listenersRef.current.delete(listener)
    }
  }, [])

  // WebSocket connection for real-time updates. 'reset' is handled here (the admin who
  // ran it keeps their row; everyone else was removed); every message reaches listeners.
  const isAdminRef = useRef(false)
  isAdminRef.current = user?.isAdmin ?? false
  const handleMessage = useCallback((type: string, data: unknown) => {
    if (type === 'reset') {
      const message = (data as { message?: unknown } | null)?.message
      setResetMessage(typeof message === 'string' ? message : '')
      if (!isAdminRef.current) setUser(null)
    }
    for (const listener of listenersRef.current) listener(type, data)
  }, [])
  useWebSockets({ userId: user?.id, onMessage: handleMessage })

  // Add the member to the app. 401 just means nobody is signed in yet.
  const loadUser = useCallback(async () => {
    try {
      const response = await apiFetch('add-user', { method: 'POST' })
      if (response.ok) {
        setUser(await response.json())
        setSignedIn(true)
        setForbidden(false)
      } else if (response.status === 403) {
        setSignedIn(true)
        setForbidden(true)
      } else if (response.status !== 401) {
        throw new Error('Failed to add user')
      }
    } catch (err) {
      console.error('Error loading user:', err)
      setError(err instanceof Error ? err.message : 'Failed to load user')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadUser()
  }, [loadUser])

  const signOut = useCallback(async () => {
    await endSession()
    setUser(null)
    setSignedIn(false)
    setForbidden(false)
  }, [])

  const value: SessionContextType = {
    user,
    signedIn,
    loading,
    error,
    forbidden,
    resetMessage,
    setResetMessage,
    join: loadUser,
    signIn,
    signOut,
    subscribeToEvents,
  }

  return (
    <SessionContext.Provider value={value}>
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
