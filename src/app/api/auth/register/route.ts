import { NextResponse } from "next/server";
import { registerSchema } from "@/lib/validators/auth";
import { parseJson, route, setSessionCookie } from "@/server/http/api";
import { authService } from "@/server/services/auth.service";

export const POST = route(
  { auth: false, rateLimit: [{ prefix: "register-ip", points: 10, windowMs: 60 * 60_000 }] },
  async ({ req, ip, userAgent }) => {
    const input = await parseJson(req, registerSchema);
    const { user, session, requiresVerification } = await authService.register(input, { ip, userAgent });
    const res = NextResponse.json({ user, requiresVerification }, { status: 201 });
    if (session) setSessionCookie(res, session.token, session.session.expiresAt);
    return res;
  },
);
