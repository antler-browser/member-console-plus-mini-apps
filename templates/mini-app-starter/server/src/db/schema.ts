import { sql } from 'drizzle-orm'
import { text, index, sqliteTable, integer } from 'drizzle-orm/sqlite-core'

export const users = sqliteTable('users', {
  // Who this is: Pocket ID's subject for a member. (A guest would be keyed by their
  // did:key — the two can never collide.) Never an email or a name: those can change.
  id: text('id').notNull().primaryKey(),
  // 'member' today. 'guest' is reserved for Local First Auth sign-ins.
  kind: text('kind', { enum: ['member', 'guest'] }).notNull().default('member'),
  name: text('name'),
  // Picture URL from Pocket ID, copied at the member's last visit.
  avatar: text('avatar'),
  createdAt : integer('created_at', { mode: 'timestamp' }).notNull().default(sql`(unixepoch())`),
}, (table) => [
  index('idx_users_created_at').on(table.createdAt),
])

// Type inference for TypeScript
export type User = typeof users.$inferSelect
export type UserInsert = typeof users.$inferInsert
