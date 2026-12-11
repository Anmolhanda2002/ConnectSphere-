import { globalSingleton } from "@/lib/global-singleton";
import type { SessionExpiredPayload } from "@/types/socket";
import type { AppServer } from "./socket-events";
import { rooms } from "./socket-rooms";

/**
 * Gives REST route handlers and services access to the running Socket.IO
 * server (for example to notify participants after a REST mutation).
 * Stored on globalThis because route handlers are bundled separately from
 * the custom server.
 */
const registry = globalSingleton<{ io: AppServer | null }>("socket-registry", () => ({ io: null }));

export function setSocketServer(io: AppServer | null): void {
  registry.io = io;
}

export function getSocketServer(): AppServer | null {
  return registry.io;
}

/**
 * Tells and disconnects every socket of a session, across all instances.
 * A no-op when no Socket.IO server is running in this process (e.g. scripts).
 */
export function disconnectSessionSockets(sessionId: string, reason: SessionExpiredPayload["reason"]): void {
  const io = registry.io;
  if (!io) return;
  const room = rooms.session(sessionId);
  io.to(room).emit("session_expired", { reason });
  io.in(room).disconnectSockets(true);
}
