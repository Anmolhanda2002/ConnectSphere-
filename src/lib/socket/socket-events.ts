import type { Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@/types/socket";

/** Typed Socket.IO client socket for the ConnectSphere event contract. */
export type AppClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export * from "@/types/socket";
