/**
 * Fan a real-time event out to every connected WebSocket client through the single
 * Durable Object instance. Fire-and-forget: a broadcast failure never fails the
 * request that triggered it.
 */

import type { Env } from './types'

export async function broadcast(env: Env, event: string, data: unknown): Promise<void> {
  try {
    const id = env.DURABLE_OBJECT.idFromName('default')
    const stub = env.DURABLE_OBJECT.get(id)
    await stub.fetch(new Request('http://do/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, data }),
    }))
  } catch (err) {
    console.error('Error notifying Durable Object:', err)
  }
}
