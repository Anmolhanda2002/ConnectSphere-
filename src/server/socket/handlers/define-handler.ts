import { z } from "zod";
import type { Logger } from "pino";
import type {
  AckResponse,
  ClientEventName,
  ClientEventPayload,
  ClientEventResponse,
  SocketErrorCode,
} from "@/types/socket";
import { AppError } from "@/server/errors";
import type { AppServer, AppSocket } from "../socket-events";

/** Throw from a handler to send a specific error code back to the client. */
export class SocketHandlerError extends Error {
  constructor(
    readonly code: Exclude<SocketErrorCode, "TIMEOUT" | "INTERNAL_ERROR">,
    message: string,
  ) {
    super(message);
    this.name = "SocketHandlerError";
  }
}

export interface HandlerContext {
  io: AppServer;
  socket: AppSocket;
  /** Authenticated user — the only trusted identity inside a handler. */
  userId: string;
  logger: Logger;
  instanceId: string;
}

export interface EventHandler<E extends ClientEventName> {
  event: E;
  schema: z.ZodType<ClientEventPayload<E>>;
  handle: (payload: ClientEventPayload<E>, ctx: HandlerContext) => Promise<ClientEventResponse<E>>;
}

function toSocketCode(code: AppError["code"]): SocketErrorCode {
  switch (code) {
    case "EMAIL_NOT_VERIFIED":
      return "FORBIDDEN";
    case "PAYLOAD_TOO_LARGE":
    case "UNSUPPORTED_MEDIA_TYPE":
      return "VALIDATION_ERROR";
    default:
      return code;
  }
}

/** Declares a typed, validated handler for one client event. */
export function defineHandler<E extends ClientEventName>(handler: EventHandler<E>): EventHandler<E> {
  return handler;
}

/**
 * Attaches a handler to a socket. Every invocation:
 *  - validates the payload with Zod,
 *  - runs the handler with the authenticated context,
 *  - always answers the acknowledgement with the standard envelope.
 */
export function bindHandler<E extends ClientEventName>(
  socket: AppSocket,
  handler: EventHandler<E>,
  baseCtx: Omit<HandlerContext, "socket" | "userId">,
): void {
  const ctx: HandlerContext = { ...baseCtx, socket, userId: socket.data.userId };

  const listener = async (raw: unknown, ack: unknown): Promise<void> => {
    const respond = (response: AckResponse<ClientEventResponse<E>>) => {
      if (typeof ack === "function") ack(response);
    };

    const parsed = handler.schema.safeParse(raw);
    if (!parsed.success) {
      respond({
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid payload",
          fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
        },
      });
      return;
    }

    try {
      respond({ ok: true, data: await handler.handle(parsed.data, ctx) });
    } catch (err) {
      if (err instanceof SocketHandlerError) {
        respond({ ok: false, error: { code: err.code, message: err.message } });
        return;
      }
      if (err instanceof AppError) {
        respond({ ok: false, error: { code: toSocketCode(err.code), message: err.message, ...err.extra } });
        return;
      }
      ctx.logger.error({ err, event: handler.event, userId: ctx.userId }, "Socket handler failed");
      respond({ ok: false, error: { code: "INTERNAL_ERROR", message: "Something went wrong" } });
    }
  };

  // Socket.IO's typed `on` cannot express a generic event name; the contract
  // is enforced by EventHandler<E> above.
  (socket.on as (event: string, fn: (...args: unknown[]) => void) => void)(handler.event, (raw, ack) => {
    void listener(raw, ack);
  });
}
