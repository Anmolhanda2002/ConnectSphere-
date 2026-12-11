import { getSocketServer } from "@/server/socket/socket-registry";
import { rooms } from "@/server/socket/socket-rooms";
import type { ServerToClientEvents } from "@/types/socket";

type EventName = keyof ServerToClientEvents;
type EventPayload<E extends EventName> = Parameters<ServerToClientEvents[E]>[0];

/**
 * Sends an event to every connection of the given users, on every instance.
 * A no-op when no Socket.IO server runs in this process (scripts, tests of
 * services without sockets).
 */
export function emitToUsers<E extends EventName>(userIds: Iterable<string>, event: E, payload: EventPayload<E>): void {
  const io = getSocketServer();
  if (!io) return;
  const targets = Array.from(new Set(userIds), (id) => rooms.user(id));
  if (targets.length === 0) return;
  // Typed emit cannot express a generic event name.
  (io.to(targets).emit as (event: string, payload: unknown) => boolean)(event, payload);
}

export function emitToUser<E extends EventName>(userId: string, event: E, payload: EventPayload<E>): void {
  emitToUsers([userId], event, payload);
}

export function emitToRoom<E extends EventName>(room: string, event: E, payload: EventPayload<E>): void {
  const io = getSocketServer();
  if (!io) return;
  (io.to(room).emit as (event: string, payload: unknown) => boolean)(event, payload);
}

export function emitToSocket<E extends EventName>(socketId: string, event: E, payload: EventPayload<E>): void {
  emitToRoom(socketId, event, payload);
}
