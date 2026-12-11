import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import next from "next";
import { getSessionCookieName } from "@/lib/auth/session-cookie";
import { connectMongo, disconnectMongo, pingMongo, supportsTransactions } from "@/lib/database/mongoose";
import { getLogger } from "@/lib/logger";
import { connectRedis, disconnectRedis, pingRedis } from "@/lib/redis/client";
import { RedisRateLimiter } from "@/lib/redis/rate-limiter";
import { getEnv } from "@/server/config/env";
import { CLIENT_IP_HEADER } from "@/server/config/constants";
import { handleHealthRequest } from "@/server/http/health";
import { startPresenceMaintenance } from "@/server/realtime/presence";
import { createSecurityHeaders } from "@/server/http/security-headers";
import { sessionRepository } from "@/server/repositories/session.repository";
import { getSessionService } from "@/server/services/session.service";
import { installGracefulShutdown } from "@/server/shutdown";
import { setSocketServer } from "@/server/socket/socket-registry";
import { createSocketServer } from "@/server/socket/socket-server";

type NextHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

/**
 * Boots one ConnectSphere instance: Next.js (pages + REST route handlers)
 * and Socket.IO on a single long-lived HTTP server.
 *
 * This must run on persistent Node.js hosting (VM, container). Serverless
 * functions cannot hold WebSocket connections.
 */
export async function startAppServer(): Promise<void> {
  const env = getEnv();
  const logger = getLogger();
  const log = logger.child({ module: "server" });
  const state = { draining: false, instanceId: env.INSTANCE_ID };

  log.info({ env: env.NODE_ENV, instance: env.INSTANCE_ID }, "Starting ConnectSphere");

  await connectMongo(env.MONGODB_URI);
  if (await supportsTransactions()) {
    log.info("MongoDB connected");
  } else {
    log.warn(
      "MongoDB connected to a standalone server: transactions are unavailable, so multi-step writes are not atomic. " +
        "Run MongoDB as a replica set (see README) for production.",
    );
  }
  const redis = await connectRedis(env.REDIS_URL, logger);
  log.info("Redis connected");

  const healthChecks = { mongodb: pingMongo, redis: () => pingRedis(redis.command) };
  const securityHeaders = createSecurityHeaders(env);
  let handleNext: NextHandler | null = null;

  const requestListener = (req: IncomingMessage, res: ServerResponse) => {
    if (handleHealthRequest(req, res, healthChecks, state)) return;

    if (!handleNext) {
      res.writeHead(503, { "retry-after": "1" }).end("Starting");
      return;
    }

    // The real peer address, for rate limiting and audit logs. Any value the
    // client sent in this header is overwritten.
    const forwarded = env.TRUST_PROXY ? String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim() : "";
    req.headers[CLIENT_IP_HEADER] = forwarded || req.socket.remoteAddress || "";

    // Direct uploads to local storage are the only large request bodies.
    const isLocalUpload = req.method === "PUT" && req.url?.startsWith("/api/storage/local");
    const bodyLimit = isLocalUpload ? env.MAX_UPLOAD_BYTES : env.MAX_HTTP_BODY_BYTES;
    const declaredLength = Number(req.headers["content-length"] ?? 0);
    if (declaredLength > bodyLimit) {
      res.writeHead(413, { "content-type": "application/json", connection: "close" });
      res.end(JSON.stringify({ error: { code: "PAYLOAD_TOO_LARGE", message: "Request body too large" } }));
      return;
    }

    if (state.draining) res.setHeader("connection", "close");

    const handler = handleNext;
    securityHeaders(req, res, (err) => {
      if (err) {
        log.error({ err }, "Security header middleware failed");
        res.statusCode = 500;
        res.end();
        return;
      }
      handler(req, res).catch((error: unknown) => {
        log.error({ err: error, url: req.url }, "Unhandled error while rendering");
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    });
  };

  // The request listener must be registered before Socket.IO attaches:
  // engine.io wraps existing listeners and diverts only /socket.io/ traffic.
  const httpServer = createServer(requestListener);
  httpServer.keepAliveTimeout = 65_000; // above typical load balancer idle timeouts (60s)
  httpServer.headersTimeout = 66_000;

  const nextApp = next({
    dev: env.isDevelopment,
    dir: process.cwd(),
    hostname: env.HOST,
    port: env.PORT,
    httpServer,
  });

  const sessions = getSessionService();
  const io = createSocketServer({
    httpServer,
    allowedOrigins: env.allowedOrigins,
    instanceId: env.INSTANCE_ID,
    logger,
    rateLimiter: new RedisRateLimiter(redis.command, {
      prefix: "socket-events",
      points: env.SOCKET_RATE_LIMIT_POINTS,
      windowMs: env.SOCKET_RATE_LIMIT_WINDOW_MS,
    }),
    auth: {
      sessionCookieName: getSessionCookieName(env.isSecureOrigin),
      resolveSession: (token) => sessions.resolveSession(token),
      onAuthenticated: (session) => sessionRepository.touch(session.id),
    },
    redisAdapter: { pub: redis.pub, sub: redis.sub },
  });
  setSocketServer(io);
  const stopPresence = startPresenceMaintenance(env.INSTANCE_ID);

  installGracefulShutdown({
    httpServer,
    io,
    logger,
    drainDelayMs: env.SHUTDOWN_DRAIN_DELAY_MS,
    timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    onDraining: () => {
      state.draining = true;
      stopPresence();
      setSocketServer(null);
    },
    closers: [
      { name: "nextjs", close: () => nextApp.close() },
      { name: "mongodb", close: disconnectMongo },
      { name: "redis", close: disconnectRedis },
    ],
  });

  await nextApp.prepare();
  handleNext = nextApp.getRequestHandler();

  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(env.PORT, env.HOST, () => {
      httpServer.off("error", reject);
      resolve();
    });
  });

  log.info({ url: env.NEXT_PUBLIC_APP_URL, port: env.PORT }, "ConnectSphere is ready");
}
