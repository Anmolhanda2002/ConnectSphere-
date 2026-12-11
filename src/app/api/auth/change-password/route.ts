import { changePasswordSchema } from "@/lib/validators/auth";
import { parseJson, route } from "@/server/http/api";
import { authService } from "@/server/services/auth.service";

export const POST = route(
  { rateLimit: [{ prefix: "change-password", points: 5, windowMs: 15 * 60_000, key: (ctx) => ctx.session?.userId ?? null }] },
  async ({ req, session, ip, userAgent }) => {
    const input = await parseJson(req, changePasswordSchema);
    await authService.changePassword(session!.userId, session!.sessionId, input.currentPassword, input.newPassword, {
      ip,
      userAgent,
    });
    return { ok: true };
  },
);
