import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";
import type { Redis } from "ioredis";
import type { Logger } from "pino";
import type { RateLimiter } from "@/lib/redis/rate-limiter";
import {
  SOCKET_CONNECT_TIMEOUT_MS,
  SOCKET_MAX_PAYLOAD_BYTES,
  SOCKET_PATH,
  SOCKET_PING_INTERVAL_MS,
  SOCKET_PING_TIMEOUT_MS,
  REDIS_KEY_PREFIX,
} from "@/server/config/constants";
import { isOriginAllowed } from "@/server/http/origin";
import { presenceService } from "@/server/realtime/presence";
import { callService } from "@/server/services/call.service";
import { registerHandlers } from "./handlers";
import { createSocketAuthMiddleware, scheduleSessionExpiry, type SocketAuthOptions } from "./socket-auth";
import type { AppServer } from "./socket-events";
import { createEventGuard } from "./socket-rate-limit";
import { joinBaseRooms } from "./socket-rooms";

export interface CreateSocketServerOptions {
  httpServer: HttpServer;
  allowedOrigins: readonly string[];
  instanceId: string;
  logger: Logger;
  rateLimiter: RateLimiter;
  auth: Omit<SocketAuthOptions, "logger">;
  /**
   * Redis connections for the Socket.IO adapter. Required in every real
   * deployment so rooms and broadcasts span all instances. Tests that run a
   * single instance may omit it to use the in-memory adapter.
   */
  redisAdapter?: { pub: Redis; sub: Redis };
}

export function createSocketServer(options: CreateSocketServerOptions): AppServer {
  const log = options.logger.child({ module: "socket" });

  const io: AppServer = new Server(options.httpServer, {
    path: SOCKET_PATH,
    serveClient: false,
    transports: ["polling", "websocket"],
    maxHttpBufferSize: SOCKET_MAX_PAYLOAD_BYTES,
    pingInterval: SOCKET_PING_INTERVAL_MS,
    pingTimeout: SOCKET_PING_TIMEOUT_MS,
    connectTimeout: SOCKET_CONNECT_TIMEOUT_MS,
    // Next.js shares this HTTP server for its own upgrade requests (HMR in dev).
    destroyUpgrade: false,
    cookie: false,
    cors: {
      origin: (origin, callback) => callback(null, isOriginAllowed(origin, options.allowedOrigins)),
      credentials: true,
      methods: ["GET", "POST"],
    },
    allowRequest: (req, callback) => {
      const allowed = isOriginAllowed(req.headers.origin, options.allowedOrigins);
      if (!allowed) log.warn({ origin: req.headers.origin }, "Rejected socket request from disallowed origin");
      callback(allowed ? null : "Origin not allowed", allowed);
    },
  });

  if (options.redisAdapter) {
    io.adapter(
      createAdapter(options.redisAdapter.pub, options.redisAdapter.sub, {
        key: `${REDIS_KEY_PREFIX}socket.io`,
        requestsTimeout: 5_000,
      }),
    );
  }

  io.use(createSocketAuthMiddleware({ ...options.auth, logger: options.logger }));

  io.on("connection", (socket) => {
    const { userId, sessionId } = socket.data;
    const socketLog = log.child({ socketId: socket.id, userId });

    socket.use(createEventGuard(socket, { rateLimiter: options.rateLimiter, logger: options.logger }));
    registerHandlers(socket, { io, logger: options.logger, instanceId: options.instanceId });
    const cancelExpiry = scheduleSessionExpiry(socket);

    joinBaseRooms(socket).catch((err: unknown) => {
      socketLog.error({ err }, "Failed to join base rooms; disconnecting");
      socket.disconnect(true);
    });

    presenceService.connect(userId, socket.id).catch((err: unknown) => socketLog.error({ err }, "Presence connect failed"));

    socketLog.info({ sessionId, transport: socket.conn.transport.name }, "Socket connected");

    socket.on("disconnect", (reason) => {
      cancelExpiry();
      socketLog.info({ reason }, "Socket disconnected");
      presenceService.disconnect(userId, socket.id).catch((err: unknown) => socketLog.error({ err }, "Presence disconnect failed"));
      callService.handleDisconnect(userId).catch((err: unknown) => socketLog.error({ err }, "Call cleanup failed"));
    });
  });

  io.engine.on("connection_error", (err: { code: number; message: string }) => {
    log.debug({ code: err.code, message: err.message }, "Engine connection error");
  });

  return io;
}
