/**
 * User model - Database operations for the app's users
 *
 * A row is this app's own record of someone who has used it. Who they are and what
 * they may do comes from the session (see ../../auth.ts), never from this table.
 */

import { eq, ne, desc, sql } from 'drizzle-orm'
import type { Principal } from '@starter/auth'
import type { Database } from '../client.js'
import { users, type User } from '../schema.js'

// Re-export types
export type { User }

/**
 * Get all users ordered by join time (most recent first)
 */
export async function getAllUsers(db: Database): Promise<User[]> {
  return await db
    .select()
    .from(users)
    .orderBy(desc(users.createdAt))
    .limit(1000)
}

/**
 * Get user by id
 */
export async function getUserById(db: Database, id: string): Promise<User | undefined> {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, id))
    .limit(1)

  return user
}

/**
 * Delete user by id
 */
export async function deleteUserById(db: Database, id: string): Promise<void> {
  await db
    .delete(users)
    .where(eq(users.id, id))
}

/**
 * Upsert the caller's row from their session, keeping name and picture in step with
 * Pocket ID.
 */
export async function addOrUpdateUser(db: Database, principal: Principal): Promise<User> {
  const [user] = await db
    .insert(users)
    .values({
      id: principal.id,
      kind: principal.kind,
      name: principal.kind === 'member' ? principal.name : null,
      avatar: principal.kind === 'member' ? (principal.picture ?? null) : null,
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        name: sql`excluded.name`,
        avatar: sql`excluded.avatar`,
      },
    })
    .returning()

  return user
}

/**
 * Delete every user except one (the admin running a reset keeps their own row)
 */
export async function deleteAllUsersExcept(db: Database, id: string): Promise<void> {
  await db.delete(users).where(ne(users.id, id))
}
