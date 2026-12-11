import { forgotPasswordSchema } from "@/lib/validators/auth";
import { enforceRateLimit, parseJson, route } from "@/server/http/api";
import { authService } from "@/server/services/auth.service";

export const POST = route(
  { auth: false, rateLimit: [{ prefix: "forgot-ip", points: 10, windowMs: 60 * 60_000 }] },
  async ({ req, ip, userAgent }) => {
    const { email } = await parseJson(req, forgotPasswordSchema);
    await enforceRateLimit({ prefix: "forgot-account", points: 3, windowMs: 60 * 60_000 }, email);
    await authService.forgotPassword(email, { ip, userAgent });
    // Same answer whether or not the account exists.
    return { ok: true };
  },
);
