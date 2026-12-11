import { createHmac, randomBytes } from "node:crypto";

/**
 * Sessions use opaque random tokens rather than JWTs so they can be revoked
 * instantly. The browser holds the raw token in an HTTP-only cookie; the
 * database stores only an HMAC of it, so a database leak does not leak
 * usable session credentials.
 */

const TOKEN_BYTES = 32;

export function generateSessionToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export function hashSessionToken(token: string, secret: string): string {
  return createHmac("sha256", secret).update(token).digest("hex");
}

/** Rejects obviously malformed tokens before touching the database. */
export function isWellFormedSessionToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}
