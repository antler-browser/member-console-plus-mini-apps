import { useEffect, useRef } from 'react'

interface UseWebSocketsOptions {
  /** Connect only while a member is in (the socket is members-only). */
  userId: string | undefined
  /**
   * Called for every broadcast, with its `type` and `data`. Keep payloads small
   * signals and have consumers refetch through the authenticated API.
   */
  onMessage?: (type: string, data: unknown) => void
}

export function useWebSockets({ userId, onMessage }: UseWebSocketsOptions) {
  // Keep the latest handler without re-opening the socket on each render
  const onMessageRef = useRef(onMessage)
  onMessageRef.current = onMessage

  useEffect(() => {
    if (!userId) return

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = `${protocol}//${window.location.host}${import.meta.env.BASE_URL}api/ws`
    const ws = new WebSocket(wsUrl)

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data)
        if (typeof data.type === 'string') onMessageRef.current?.(data.type, data.data)
      } catch (err) {
        console.error('WebSocket message error:', err)
      }
    }

    ws.onerror = (err) => {
      console.error('WebSocket error:', err)
    }

    return () => ws.close()
  }, [userId])
}
