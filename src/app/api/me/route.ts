import { NextResponse } from "next/server";
import { confirmPasswordSchema, profileSchema } from "@/lib/validators/auth";
import { clearSessionCookie, parseJson, route } from "@/server/http/api";
import { authService } from "@/server/services/auth.service";
import { userService } from "@/server/services/user.service";

export const GET = route({}, async ({ session }) => ({ user: await userService.getMe(session!.userId) }));

export const PATCH = route({}, async ({ req, session }) => {
  const input = await parseJson(req, profileSchema);
  return { user: await userService.updateProfile(session!.userId, input) };
});

/** Permanently deletes the account (password required). */
export const DELETE = route(
  { rateLimit: [{ prefix: "delete-account", points: 5, windowMs: 15 * 60_000, key: (ctx) => ctx.session?.userId ?? null }] },
  async ({ req, session, ip, userAgent }) => {
    const { password } = await parseJson(req, confirmPasswordSchema);
    await authService.deleteAccount(session!.userId, password, { ip, userAgent });
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(res);
    return res;
  },
);
