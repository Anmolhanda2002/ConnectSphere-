import type { Event } from "socket.io";
import type { Logger } from "pino";
import type { RateLimiter } from "@/lib/redis/rate-limiter";
import {
  CLIENT_EVENTS,
  EVENT_COSTS,
  UNMETERED_EVENTS,
  type AckResponse,
  type ClientEventName,
  type SocketError,
} from "@/types/socket";
import type { AppSocket } from "./socket-events";

const ALLOWED_EVENTS: ReadonlySet<string> = new Set(CLIENT_EVENTS);

function replyWithError(args: unknown[], error: SocketError): void {
  const ack = args.at(-1);
  if (typeof ack === "function") {
    (ack as (response: AckResponse<never>) => void)({ ok: false, error });
  }
}

export interface EventGuardOptions {
  rateLimiter: RateLimiter;
  logger: Logger;
}

/**
 * Per-socket middleware that runs before every incoming event:
 *  1. Drops events that are not part of the contract (no arbitrary room
 *     joins or undocumented operations).
 *  2. Applies the per-user rate limit. The key is the user, not the socket,
 *     so opening more tabs does not raise the budget.
 */
export function createEventGuard(socket: AppSocket, options: EventGuardOptions) {
  const log = options.logger.child({ module: "socket-guard", userId: socket.data.userId });

  return (packet: Event, next: (err?: Error) => void): void => {
    const [event, ...args] = packet;

    if (typeof event !== "string" || !ALLOWED_EVENTS.has(event)) {
      log.warn({ event: String(event) }, "Rejected unknown socket event");
      replyWithError(args, { code: "UNKNOWN_EVENT", message: "Unsupported event" });
      return;
    }

    const name = event as ClientEventName;
    if (UNMETERED_EVENTS.has(name)) {
      next();
      return;
    }

    options.rateLimiter
      .consume(`socket:${socket.data.userId}`, EVENT_COSTS[name] ?? 1)
      .then((result) => {
        if (result.allowed) {
          next();
          return;
        }
        log.warn({ event }, "Socket event rate limit exceeded");
        replyWithError(args, {
          code: "RATE_LIMITED",
          message: "Too many requests, slow down",
          retryAfterMs: result.resetInMs,
        });
      })
      .catch((err: unknown) => {
        // Fail closed: if the limiter is unavailable, refuse the event rather
        // than let unthrottled traffic through.
        log.error({ err, event }, "Rate limiter unavailable");
        replyWithError(args, { code: "INTERNAL_ERROR", message: "Temporarily unavailable" });
      });
  };
}
