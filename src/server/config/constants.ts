export { SOCKET_PATH } from "@/types/socket";

/**
 * Maximum size of a single Socket.IO packet. Files never travel over the socket
 * (they go directly to object storage via pre-signed URLs), so this stays small.
 */
export const SOCKET_MAX_PAYLOAD_BYTES = 100 * 1024;

export const SOCKET_PING_INTERVAL_MS = 25_000;
export const SOCKET_PING_TIMEOUT_MS = 20_000;
export const SOCKET_CONNECT_TIMEOUT_MS = 10_000;

/** Prefix for every key this application writes to Redis. */
export const REDIS_KEY_PREFIX = "cs:";

/**
 * Header set by the custom server with the real peer address (any value sent
 * by the client is overwritten). Read by route handlers for rate limiting.
 */
export const CLIENT_IP_HEADER = "x-cs-client-ip";

export const HEALTH_PATHS = {
  liveness: "/healthz",
  readiness: "/readyz",
} as const;
