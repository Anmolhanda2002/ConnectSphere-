import type { IncomingMessage, ServerResponse } from "node:http";
import helmet from "helmet";
import type { Env } from "@/server/config/env";

type Middleware = (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void;

/**
 * Baseline security headers for every HTTP response.
 *
 * The Content Security Policy currently allows inline scripts because the
 * App Router streams inline bootstrap scripts. Phase 9 replaces this with a
 * per-request nonce policy.
 */
export function createSecurityHeaders(env: Env): Middleware {
  const socketOrigin = env.NEXT_PUBLIC_SOCKET_URL ? new URL(env.NEXT_PUBLIC_SOCKET_URL).origin : env.appOrigin;
  const toWs = (origin: string) => origin.replace(/^http/, "ws");
  const connectSrc = Array.from(new Set(["'self'", socketOrigin, toWs(socketOrigin), toWs(env.appOrigin)]));

  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", ...(env.isDevelopment ? ["'unsafe-eval'"] : [])],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "blob:", ...(env.R2_PUBLIC_URL ? [new URL(env.R2_PUBLIC_URL).origin] : [])],
        fontSrc: ["'self'", "data:"],
        mediaSrc: ["'self'", "blob:"],
        connectSrc,
        workerSrc: ["'self'", "blob:"],
        ...(env.isSecureOrigin ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    // HSTS only makes sense once the site is actually served over HTTPS.
    strictTransportSecurity: env.isSecureOrigin ? { maxAge: 63_072_000, includeSubDomains: true } : false,
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
  }) as Middleware;
}
