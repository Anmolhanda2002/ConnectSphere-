import type { Namespace, Server, Socket } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "@/types/socket";

/** Messages exchanged between server instances via `serverSideEmit`. None yet. */
export type InterServerEvents = Record<string, never>;

/**
 * Per-connection state set by the authentication middleware. Handlers read
 * the acting user exclusively from here — never from event payloads.
 */
export interface SocketData {
  userId: string;
  sessionId: string;
  sessionExpiresAt: number;
  connectedAt: number;
}

export type AppServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
export type AppNamespace = Namespace<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
export type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

export * from "@/types/socket";
