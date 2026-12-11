import os from "node:os";
import { z } from "zod";

/**
 * Server-side environment configuration.
 *
 * Every variable is validated once at process start-up. A misconfigured
 * deployment fails fast with a readable error instead of misbehaving later.
 *
 * Variables for features delivered in later phases (object storage, SMTP,
 * TURN) are accepted as optional here; their phase makes them required.
 */

/** Treat empty strings (common in .env files) as "not set". */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === "" ? undefined : v), schema.optional());

const withDefault = <T extends z.ZodType>(schema: T, fallback: z.input<T>) =>
  z.preprocess((v) => (v === "" || v === undefined ? fallback : v), schema);

const booleanFlag = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

const originList = z.string().transform((value, ctx) => {
  const origins: string[] = [];
  for (const raw of value.split(",")) {
    const entry = raw.trim();
    if (!entry) continue;
    try {
      origins.push(new URL(entry).origin);
    } catch {
      ctx.addIssue({ code: "custom", message: `Invalid origin "${entry}"` });
    }
  }
  return origins;
});

export const envSchema = z
  .object({
    NODE_ENV: withDefault(z.enum(["development", "test", "production"]), "development"),
    HOST: withDefault(z.string().min(1), "0.0.0.0"),
    PORT: withDefault(z.coerce.number().int().min(1).max(65535), 3000),
    INSTANCE_ID: optional(z.string().min(1).max(64)),

    NEXT_PUBLIC_APP_URL: z.url(),
    NEXT_PUBLIC_SOCKET_URL: optional(z.url()),

    MONGODB_URI: z.string().min(1),
    REDIS_URL: z.string().min(1),

    SESSION_SECRET: z
      .string()
      .min(32, "SESSION_SECRET must be at least 32 characters (use `openssl rand -base64 48`)"),
    SESSION_TTL_DAYS: withDefault(z.coerce.number().int().min(1).max(365), 30),
    COOKIE_DOMAIN: optional(z.string().min(1)),
    CORS_ORIGINS: withDefault(originList, ""),
    TRUST_PROXY: withDefault(booleanFlag, "false"),

    LOG_LEVEL: withDefault(
      z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]),
      "info",
    ),
    LOG_PRETTY: withDefault(booleanFlag, "false"),

    /** Time to keep serving after readiness flips to 503, so load balancers stop routing to us. */
    SHUTDOWN_DRAIN_DELAY_MS: withDefault(z.coerce.number().int().min(0).max(60_000), 0),
    /** Hard upper bound for graceful shutdown before the process force-exits. */
    SHUTDOWN_TIMEOUT_MS: withDefault(z.coerce.number().int().min(1_000).max(120_000), 25_000),

    /** Per-user Socket.IO event budget, shared across all of a user's connections and instances. */
    SOCKET_RATE_LIMIT_POINTS: withDefault(z.coerce.number().int().min(1), 120),
    SOCKET_RATE_LIMIT_WINDOW_MS: withDefault(z.coerce.number().int().min(100), 10_000),

    MAX_HTTP_BODY_BYTES: withDefault(z.coerce.number().int().min(1_024), 1_048_576),

    /** When true, users must verify their e-mail address before they can sign in. */
    REQUIRE_EMAIL_VERIFICATION: withDefault(booleanFlag, "false"),
    /** Authors may edit a message for this long after sending. 0 disables the limit. */
    MESSAGE_EDIT_WINDOW_MINUTES: withDefault(z.coerce.number().int().min(0), 15),
    /** "Delete for everyone" is allowed for this long after sending. 0 disables the limit. */
    MESSAGE_DELETE_WINDOW_HOURS: withDefault(z.coerce.number().int().min(0), 48),
    MAX_GROUP_MEMBERS: withDefault(z.coerce.number().int().min(3).max(5_000), 512),

    // Object storage
    STORAGE_DRIVER: withDefault(z.enum(["local", "s3"]), "local"),
    LOCAL_STORAGE_DIR: withDefault(z.string().min(1), ".data/uploads"),
    MAX_UPLOAD_BYTES: withDefault(z.coerce.number().int().min(1_024), 100 * 1024 * 1024),
    /** Optional ClamAV daemon for malware scanning of uploads. */
    CLAMAV_HOST: optional(z.string()),
    CLAMAV_PORT: withDefault(z.coerce.number().int().min(1).max(65535), 3310),

    // S3-compatible storage (Cloudflare R2 by default)
    R2_ACCOUNT_ID: optional(z.string()),
    R2_ACCESS_KEY_ID: optional(z.string()),
    R2_SECRET_ACCESS_KEY: optional(z.string()),
    R2_BUCKET_NAME: optional(z.string()),
    R2_PUBLIC_URL: optional(z.url()),
    /** Generic S3-compatible endpoint; overrides the R2 endpoint derived from R2_ACCOUNT_ID. */
    S3_ENDPOINT: optional(z.url()),
    S3_REGION: withDefault(z.string().min(1), "auto"),

    // Transactional e-mail (verification, password reset). Without SMTP_HOST, e-mails are logged.
    SMTP_HOST: optional(z.string()),
    SMTP_PORT: optional(z.coerce.number().int().min(1).max(65535)),
    SMTP_USER: optional(z.string()),
    SMTP_PASSWORD: optional(z.string()),
    SMTP_SECURE: withDefault(booleanFlag, "false"),
    MAIL_FROM: withDefault(z.string().min(3), "ConnectSphere <no-reply@connectsphere.local>"),

    // WebRTC
    STUN_URLS: withDefault(z.string(), "stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302"),
    TURN_URL: optional(z.string()),
    TURN_USERNAME: optional(z.string()),
    TURN_CREDENTIAL: optional(z.string()),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_DRIVER === "s3") {
      for (const key of ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME"] as const) {
        if (!env[key]) ctx.addIssue({ code: "custom", path: [key], message: `${key} is required when STORAGE_DRIVER=s3` });
      }
      if (!env.R2_ACCOUNT_ID && !env.S3_ENDPOINT) {
        ctx.addIssue({ code: "custom", path: ["S3_ENDPOINT"], message: "Set R2_ACCOUNT_ID or S3_ENDPOINT" });
      }
    }
    if (env.NODE_ENV === "production" && /change[-_ ]?me/i.test(env.SESSION_SECRET)) {
      ctx.addIssue({
        code: "custom",
        path: ["SESSION_SECRET"],
        message: "SESSION_SECRET still contains the example placeholder value",
      });
    }
  });

export type RawEnv = z.infer<typeof envSchema>;

export interface Env extends RawEnv {
  INSTANCE_ID: string;
  isProduction: boolean;
  isDevelopment: boolean;
  isTest: boolean;
  /** True when the public URL is served over HTTPS; drives Secure cookies and HSTS. */
  isSecureOrigin: boolean;
  appOrigin: string;
  /** Exact-match list of origins allowed for CORS and Socket.IO handshakes. */
  allowedOrigins: readonly string[];
}

export class EnvValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`Invalid environment configuration:\n  - ${issues.join("\n  - ")}`);
    this.name = "EnvValidationError";
  }
}

export function parseEnv(source: NodeJS.ProcessEnv | Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new EnvValidationError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`),
    );
  }

  const raw = result.data;
  const appUrl = new URL(raw.NEXT_PUBLIC_APP_URL);
  const allowedOrigins = Array.from(new Set([appUrl.origin, ...raw.CORS_ORIGINS]));

  return {
    ...raw,
    INSTANCE_ID: raw.INSTANCE_ID ?? `${os.hostname()}-${process.pid}`,
    isProduction: raw.NODE_ENV === "production",
    isDevelopment: raw.NODE_ENV === "development",
    isTest: raw.NODE_ENV === "test",
    isSecureOrigin: appUrl.protocol === "https:",
    appOrigin: appUrl.origin,
    allowedOrigins,
  };
}

const ENV_KEY = Symbol.for("connectsphere.env");
type EnvHolder = { [ENV_KEY]?: Env };

/** Returns the validated environment, parsing `process.env` on first use. */
export function getEnv(): Env {
  const holder = globalThis as EnvHolder;
  holder[ENV_KEY] ??= parseEnv(process.env);
  return holder[ENV_KEY];
}
