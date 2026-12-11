import { NextResponse } from "next/server";
import { loginSchema } from "@/lib/validators/auth";
import { AppError } from "@/server/errors";
import { enforceRateLimit, parseJson, route, setSessionCookie } from "@/server/http/api";
import { authService } from "@/server/services/auth.service";

/**
 * Brute-force protection: per IP (30 / 15 min) and per account identifier
 * (8 / 15 min), so neither one address nor many addresses can hammer an account.
 */
export const POST = route(
  { auth: false, rateLimit: [{ prefix: "login-ip", points: 30, windowMs: 15 * 60_000 }] },
  async ({ req, ip, userAgent }) => {
    const input = await parseJson(req, loginSchema);
    await enforceRateLimit({ prefix: "login-account", points: 8, windowMs: 15 * 60_000 }, input.identifier);
    try {
      const { user, session } = await authService.login(input, { ip, userAgent });
      const res = NextResponse.json({ user });
      setSessionCookie(res, session.token, session.session.expiresAt);
      return res;
    } catch (error) {
      if (error instanceof AppError && error.code === "EMAIL_NOT_VERIFIED") {
        await authService.resendVerificationForEmail(input.identifier).catch(() => undefined);
      }
      throw error;
    }
  },
);
