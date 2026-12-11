import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionCookieName } from "@/lib/auth/session-cookie";
import { connectMongo } from "@/lib/database/mongoose";
import { getLogger } from "@/lib/logger";
import { getRedis } from "@/lib/redis/client";
import { RedisRateLimiter } from "@/lib/redis/rate-limiter";
import { CLIENT_IP_HEADER } from "@/server/config/constants";
import { getEnv } from "@/server/config/env";
import { AppError } from "@/server/errors";
import { isOriginAllowed } from "@/server/http/origin";
import { getSessionService } from "@/server/services/session.service";

export { CLIENT_IP_HEADER };

export interface AuthContext {
  userId: string;
  sessionId: string;
}

export interface RouteContext<P> {
  req: NextRequest;
  params: P;
  session: AuthContext | null;
  ip: string | null;
  userAgent: string | null;
}

export interface RateLimitRule {
  prefix: string;
  points: number;
  windowMs: number;
  /** Builds the limiter key; defaults to the client IP. */
  key?: (ctx: RouteContext<unknown>, body?: unknown) => string | null;
}

interface RouteOptions {
  /** Require a valid session (default true). */
  auth?: boolean;
  rateLimit?: RateLimitRule[];
}

type Handler<P> = (ctx: RouteContext<P>) => Promise<Response | unknown>;

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function jsonError(error: AppError): NextResponse {
  return NextResponse.json(
    { error: { code: error.code, message: error.message, ...error.extra } },
    {
      status: error.status,
      headers: error.extra.retryAfterMs
        ? { "retry-after": String(Math.ceil(error.extra.retryAfterMs / 1000)) }
        : undefined,
    },
  );
}

export async function readSession(req: NextRequest): Promise<AuthContext | null> {
  const env = getEnv();
  const token = req.cookies.get(getSessionCookieName(env.isSecureOrigin))?.value;
  if (!token) return null;
  const session = await getSessionService().resolveSession(token);
  return session ? { userId: session.userId, sessionId: session.id } : null;
}

export async function enforceRateLimit(rule: RateLimitRule, key: string): Promise<void> {
  const limiter = new RedisRateLimiter(getRedis(), { prefix: rule.prefix, points: rule.points, windowMs: rule.windowMs });
  const result = await limiter.consume(key);
  if (!result.allowed) {
    throw new AppError("RATE_LIMITED", "Too many attempts. Please wait and try again.", {
      retryAfterMs: result.resetInMs,
    });
  }
}

/**
 * Wraps a Route Handler with the cross-cutting concerns every API needs:
 * database connection, CSRF origin check on mutations, session validation,
 * rate limiting and uniform error responses.
 *
 * CSRF: session cookies are SameSite=Lax, and every state-changing request
 * must carry an Origin header from the allowlist (browsers always send it on
 * POST/PUT/PATCH/DELETE).
 */
export function route<P = Record<string, never>>(options: RouteOptions, handler: Handler<P>) {
  return async (req: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    // Read the request before anything else: with Cache Components, touching
    // request data marks the handler dynamic so it is never prerendered at build.
    const method = req.method;
    const origin = req.headers.get("origin");
    const env = getEnv();
    try {
      if (MUTATING.has(method)) {
        if (!origin || !isOriginAllowed(origin, env.allowedOrigins)) {
          throw new AppError("FORBIDDEN", "Cross-origin request blocked");
        }
      }

      await connectMongo(env.MONGODB_URI);
      const session = await readSession(req);
      if (options.auth !== false && !session) throw new AppError("UNAUTHORIZED", "Please sign in to continue");

      const ctx: RouteContext<P> = {
        req,
        params: (await context.params) ?? ({} as P),
        session,
        ip: req.headers.get(CLIENT_IP_HEADER),
        userAgent: req.headers.get("user-agent")?.slice(0, 512) ?? null,
      };

      for (const rule of options.rateLimit ?? []) {
        const key = rule.key ? rule.key(ctx as RouteContext<unknown>) : ctx.ip;
        if (key) await enforceRateLimit(rule, key);
      }

      const result = await handler(ctx);
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true }, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      if (error instanceof AppError) return jsonError(error);
      getLogger().error({ err: error, url: req.url, method: req.method }, "API route failed");
      return jsonError(new AppError("INTERNAL_ERROR", "Something went wrong"));
    }
  };
}

/** Parses and validates a JSON body. */
export async function parseJson<T extends z.ZodType>(req: NextRequest, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new AppError("VALIDATION_ERROR", "Request body must be valid JSON");
  }
  return parseWith(schema, raw);
}

export function parseQuery<T extends z.ZodType>(req: NextRequest, schema: T): z.infer<T> {
  return parseWith(schema, Object.fromEntries(req.nextUrl.searchParams));
}

export function parseWith<T extends z.ZodType>(schema: T, raw: unknown): z.infer<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "Invalid request", {
      fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    });
  }
  return parsed.data;
}

export const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid id");

/** Sets the session cookie on a response. */
export function setSessionCookie(res: NextResponse, token: string, expiresAt: Date): void {
  const env = getEnv();
  res.cookies.set(getSessionCookieName(env.isSecureOrigin), token, {
    httpOnly: true,
    secure: env.isSecureOrigin,
    sameSite: "lax",
    path: "/",
    domain: env.COOKIE_DOMAIN,
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  const env = getEnv();
  res.cookies.set(getSessionCookieName(env.isSecureOrigin), "", {
    httpOnly: true,
    secure: env.isSecureOrigin,
    sameSite: "lax",
    path: "/",
    domain: env.COOKIE_DOMAIN,
    maxAge: 0,
  });
}
