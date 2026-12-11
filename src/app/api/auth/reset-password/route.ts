import { resetPasswordSchema } from "@/lib/validators/auth";
import { parseJson, route } from "@/server/http/api";
import { authService } from "@/server/services/auth.service";

export const POST = route(
  { auth: false, rateLimit: [{ prefix: "reset-password", points: 10, windowMs: 15 * 60_000 }] },
  async ({ req, ip, userAgent }) => {
    const { token, password } = await parseJson(req, resetPasswordSchema);
    await authService.resetPassword(token, password, { ip, userAgent });
    return { ok: true };
  },
);
