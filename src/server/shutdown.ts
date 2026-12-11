import type { Server as HttpServer } from "node:http";
import type { Logger } from "pino";
import type { AppServer } from "@/server/socket/socket-events";

export interface GracefulShutdownOptions {
  httpServer: HttpServer;
  io: AppServer;
  logger: Logger;
  /** Keep serving this long after readiness turns 503 so load balancers can react. */
  drainDelayMs: number;
  /** Force exit if shutdown has not finished within this time. */
  timeoutMs: number;
  onDraining: () => void;
  /** Closed in order after connections stop (Next.js, then MongoDB, then Redis). */
  closers: Array<{ name: string; close: () => Promise<void> }>;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Shutdown sequence:
 *  1. Mark the instance as draining (readiness → 503).
 *  2. Wait `drainDelayMs` for the load balancer to stop routing here.
 *  3. Close Socket.IO. Sockets close at the transport level, so clients
 *     reconnect automatically — to another instance behind the balancer.
 *  4. Stop accepting HTTP connections and let in-flight requests finish.
 *  5. Close Next.js, MongoDB and Redis.
 */
export function installGracefulShutdown(options: GracefulShutdownOptions): (reason: string) => Promise<void> {
  const log = options.logger.child({ module: "shutdown" });
  let shuttingDown: Promise<void> | null = null;

  const shutdown = (reason: string, exitCode = 0): Promise<void> => {
    if (shuttingDown) return shuttingDown;
    shuttingDown = (async () => {
      log.info({ reason }, "Graceful shutdown started");
      const forceExit = setTimeout(() => {
        log.error("Graceful shutdown timed out; forcing exit");
        process.exit(1);
      }, options.timeoutMs);
      forceExit.unref();

      options.onDraining();
      if (options.drainDelayMs > 0) await delay(options.drainDelayMs);

      // io.close() also closes the underlying HTTP server.
      const httpClosed = new Promise<void>((resolve) => {
        options.io.close(() => resolve());
        options.httpServer.closeIdleConnections();
      });
      await httpClosed;

      for (const closer of options.closers) {
        try {
          await closer.close();
          log.info({ dependency: closer.name }, "Closed");
        } catch (err) {
          log.error({ err, dependency: closer.name }, "Failed to close cleanly");
        }
      }

      clearTimeout(forceExit);
      log.info("Shutdown complete");
      process.exit(exitCode);
    })();
    return shuttingDown;
  };

  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.on("uncaughtException", (err) => {
    log.fatal({ err }, "Uncaught exception");
    void shutdown("uncaughtException", 1);
  });
  process.on("unhandledRejection", (reason) => {
    log.error({ err: reason }, "Unhandled promise rejection");
  });

  return shutdown;
}
