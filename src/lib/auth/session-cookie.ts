import { parseCookie } from "cookie";

const BASE_NAME = "cs_session";

/**
 * Cookie name for the session token. On HTTPS the `__Secure-` prefix makes
 * browsers refuse the cookie unless it was set with the Secure attribute.
 */
export function getSessionCookieName(secure: boolean): string {
  return secure ? `__Secure-${BASE_NAME}` : BASE_NAME;
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  const value = parseCookie(header)[name];
  return value === undefined || value === "" ? undefined : value;
}
