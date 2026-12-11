import type { ExtendedError } from "socket.io";
import type { Logger } from "pino";
import { readCookie } from "@/lib/auth/session-cookie";
import type { HandshakeErrorData } from "@/types/socket";
import type { AppSocket } from "./socket-events";

export interface ResolvedSession {
  id: string;
  userId: string;
  expiresAt: Date;
}

export interface SocketAuthOptions {
  sessionCookieName: string;
  resolveSession: (token: string) => Promise<ResolvedSession | null>;
  /** Called after a successful handshake; failures are logged, not fatal. */
  onAuthenticated?: (session: ResolvedSession) => Promise<void>;
  logger: Logger;
}

export function handshakeError(code: HandshakeErrorData["code"], message: string): ExtendedError {
  const error = new Error(message) as ExtendedError;
  error.data = { code } satisfies HandshakeErrorData;
  return error;
}

/**
 * Handshake authentication.
 *
 * The session token is read only from the HTTP-only session cookie sent with
 * the handshake request. Anything the client puts in `handshake.auth` or the
 * query string is ignored, so a client cannot claim another identity.
 */
export function createSocketAuthMiddleware(options: SocketAuthOptions) {
  const log = options.logger.child({ module: "socket-auth" });

  return async (socket: AppSocket, next: (err?: ExtendedError) => void): Promise<void> => {
    try {
      const token = readCookie(socket.request.headers.cookie, options.sessionCookieName);
      if (!token) {
        next(handshakeError("UNAUTHORIZED", "Authentication required"));
        return;
      }

      const session = await options.resolveSession(token);
      if (!session) {
        log.debug({ address: socket.handshake.address }, "Rejected handshake with invalid session");
        next(handshakeError("UNAUTHORIZED", "Session is invalid or has expired"));
        return;
      }

      socket.data = {
        userId: session.userId,
        sessionId: session.id,
        sessionExpiresAt: session.expiresAt.getTime(),
        connectedAt: Date.now(),
      };

      options.onAuthenticated?.(session).catch((err: unknown) =>
        log.warn({ err, sessionId: session.id }, "Post-authentication hook failed"),
      );
      next();
    } catch (err) {
      log.error({ err }, "Socket authentication failed unexpectedly");
      next(handshakeError("INTERNAL_ERROR", "Authentication is temporarily unavailable"));
    }
  };
}

/** Longest delay Node timers support (~24.8 days). */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * Disconnects the socket when its session expires, so a long-lived
 * connection cannot outlive the session that authorised it.
 * Returns a function that cancels the timer.
 */
export function scheduleSessionExpiry(socket: AppSocket, now: () => number = Date.now): () => void {
  let timer: NodeJS.Timeout | undefined;

  const arm = () => {
    const remaining = socket.data.sessionExpiresAt - now();
    if (remaining <= 0) {
      socket.emit("session_expired", { reason: "expired" });
      socket.disconnect(true);
      return;
    }
    timer = setTimeout(arm, Math.min(remaining, MAX_TIMER_MS));
    timer.unref?.();
  };

  arm();
  return () => clearTimeout(timer);
}
