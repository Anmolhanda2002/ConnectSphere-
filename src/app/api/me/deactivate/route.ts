import { NextResponse } from "next/server";
import { confirmPasswordSchema } from "@/lib/validators/auth";
import { clearSessionCookie, parseJson, route } from "@/server/http/api";
import { authService } from "@/server/services/auth.service";

/** Deactivates the account; signing in again reactivates it. */
export const POST = route(
  { rateLimit: [{ prefix: "deactivate", points: 5, windowMs: 15 * 60_000, key: (ctx) => ctx.session?.userId ?? null }] },
  async ({ req, session, ip, userAgent }) => {
    const { password } = await parseJson(req, confirmPasswordSchema);
    await authService.deactivate(session!.userId, password, { ip, userAgent });
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res);
    return res;
  },
);
