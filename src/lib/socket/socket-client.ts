import { io, type ManagerOptions, type SocketOptions } from "socket.io-client";
import { SOCKET_PATH, type AppClientSocket } from "./socket-events";

export interface SocketClientOptions {
  /** Socket server origin. Omit to use the page's own origin. */
  url?: string;
  /** Node.js only (tests/tools): headers such as a session cookie. */
  extraHeaders?: Record<string, string>;
  transports?: ManagerOptions["transports"];
}

/**
 * Creates a configured — but not yet connected — client socket.
 *
 * Transport strategy: try WebSocket first and fall back to HTTP long-polling
 * when WebSockets are blocked (`tryAllTransports`). Long-polling across
 * several server instances requires sticky sessions at the load balancer;
 * see docs/ARCHITECTURE.md.
 */
export function createSocketClient(options: SocketClientOptions = {}): AppClientSocket {
  const config: Partial<ManagerOptions & SocketOptions> = {
    path: SOCKET_PATH,
    autoConnect: false,
    withCredentials: true,
    transports: options.transports ?? ["websocket", "polling"],
    tryAllTransports: true,
    reconnection: true,
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 15_000,
    randomizationFactor: 0.5,
    timeout: 10_000,
    ...(options.extraHeaders ? { extraHeaders: options.extraHeaders } : {}),
  };
  return options.url ? io(options.url, config) : io(config);
}

let browserSocket: AppClientSocket | null = null;

/**
 * The one socket for this browser tab. Components must use this (normally via
 * `useSocket()`) instead of creating their own connections.
 */
export function getBrowserSocket(): AppClientSocket {
  if (typeof window === "undefined") {
    throw new Error("getBrowserSocket() is browser-only; do not call it during server rendering");
  }
  browserSocket ??= createSocketClient({ url: process.env.NEXT_PUBLIC_SOCKET_URL || undefined });
  return browserSocket;
}

/** Fully tears down the tab's socket, e.g. on logout. */
export function destroyBrowserSocket(): void {
  browserSocket?.removeAllListeners();
  browserSocket?.disconnect();
  browserSocket = null;
}
