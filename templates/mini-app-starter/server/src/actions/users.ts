/**
 * User actions: the starter's example data. A row is this app's own record of someone
 * who has used it; who they are and what they may do comes from the session.
 */

import * as z from 'zod/v4'
import { defineAction } from './types'
import { broadcast } from '../broadcast'
import * as UserModel from '../db/models/users'

export const joinApp = defineAction({
  name: 'join_app',
  title: 'Join the app',
  description:
    "Add the signed-in member to the app, or refresh their row. Name and picture are copied from the session, which gets them from Pocket ID. Broadcasts 'user-joined'.",
  role: 'member',
  input: z.object({}),
  async run({ env, db, member, isAdmin }) {
    const user = await UserModel.addOrUpdateUser(db, member)
    await broadcast(env, 'user-joined', user)
    return { ...user, isAdmin }
  },
})

export const leaveApp = defineAction({
  name: 'leave_app',
  title: 'Leave the app',
  description: "Remove the signed-in member's own row. Broadcasts 'user-left'.",
  role: 'member',
  input: z.object({}),
  async run({ env, db, member }) {
    await UserModel.deleteUserById(db, member.id)
    await broadcast(env, 'user-left', { id: member.id })
    return { success: true, id: member.id }
  },
})

export const listUsers = defineAction({
  name: 'list_users',
  title: 'List users',
  description: 'Everyone who has joined the app, most recent first.',
  role: 'member',
  readOnly: true,
  input: z.object({}),
  async run({ db }) {
    return { users: await UserModel.getAllUsers(db) }
  },
})

export const resetApp = defineAction({
  name: 'reset_app',
  title: 'Reset the app',
  description:
    "Admin only. Broadcasts 'reset' with a message to every connected client, then removes every user except the admin running it.",
  role: 'admin',
  input: z.object({
    message: z.string('Missing or invalid message').trim().min(1, 'Missing or invalid message'),
  }),
  async run({ env, db, member }, { message }) {
    await broadcast(env, 'reset', { message })
    await UserModel.deleteAllUsersExcept(db, member.id)
    return { success: true }
  },
})
