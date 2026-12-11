import type { AppSocket } from "./socket-events";

/**
 * Room naming and membership policy.
 *
 * Clients can never join rooms themselves: there is no client event for it.
 * The server decides membership from authenticated state:
 *  - `user:<userId>`        every connection of a user (all tabs/devices)
 *  - `session:<sessionId>`  every connection of one login session (for revocation)
 *  - `conversation:<id>`    added in Phase 3, after a membership check in MongoDB
 */
export const rooms = {
  user: (userId: string) => `user:${userId}`,
  session: (sessionId: string) => `session:${sessionId}`,
  conversation: (conversationId: string) => `conversation:${conversationId}`,
} as const;

/** Joins the rooms every authenticated connection belongs to. */
export async function joinBaseRooms(socket: AppSocket): Promise<void> {
  await socket.join([rooms.user(socket.data.userId), rooms.session(socket.data.sessionId)]);
}
