import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react'
import { useWebSockets } from './useWebSockets'
import { apiFetch, signIn, signOut as endSession } from '../lib/api'

/** The signed-in member's row in this app, plus whether they administer it. */
export interface User {
  id: string
  name: string | null
  avatar: string | null
  isAdmin: boolean
}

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
}

const SessionContext = createContext<SessionContextType | undefined>(undefined)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [signedIn, setSignedIn] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [forbidden, setForbidden] = useState(false)

  // WebSocket connection for real-time updates
  const handleReset = useCallback(() => setUser(null), [])
  const { resetMessage, setResetMessage } = useWebSockets({
    userId: user?.id,
    isAdmin: user?.isAdmin ?? false,
    onReset: handleReset,
  })

  // Add the member to the app. 401 just means nobody is signed in yet.
  const loadUser = useCallback(async () => {
    try {
      const response = await apiFetch('add-user', { method: 'POST' })
      if (response.ok) {
        setUser(await response.json())
        setSignedIn(true)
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
