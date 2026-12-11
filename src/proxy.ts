import { NextResponse, type NextRequest } from "next/server";

/**
 * Fast routing guard based on the presence of the session cookie. It only
 * decides where to send the user; the session itself is validated by every
 * API route and the Socket.IO handshake (an invalid cookie is cleared by the
 * client, which then lands on /login).
 */
const PROTECTED = ["/chat", "/contacts", "/groups", "/calls", "/settings"];
const GUEST_ONLY = ["/login", "/register"];

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = request.cookies.has("cs_session") || request.cookies.has("__Secure-cs_session");

  if (!hasSession && PROTECTED.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(url);
  }
  if (hasSession && GUEST_ONLY.includes(pathname)) {
    return NextResponse.redirect(new URL("/chat", request.url));
  }
  if (hasSession && pathname === "/") {
    return NextResponse.redirect(new URL("/chat", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/register", "/chat/:path*", "/contacts/:path*", "/groups/:path*", "/calls/:path*", "/settings/:path*"],
};
