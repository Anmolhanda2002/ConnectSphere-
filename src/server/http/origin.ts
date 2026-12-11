/**
 * Origin allowlist check, shared by CORS and the WebSocket handshake.
 *
 * Browsers do not apply CORS to WebSocket upgrades, so the handshake must
 * check `Origin` itself or any website could open an authenticated socket
 * with the visitor's cookies (cross-site WebSocket hijacking).
 *
 * A missing Origin is allowed: browsers always send it on cross-origin
 * requests, and same-origin polling GETs or non-browser clients may omit it.
 * Those still need a valid session cookie.
 */
export function isOriginAllowed(origin: string | undefined, allowedOrigins: readonly string[]): boolean {
  if (origin === undefined) return true;
  // "null" comes from sandboxed iframes, file:// pages and some redirects.
  if (origin === "null") return false;
  return allowedOrigins.includes(origin);
}
