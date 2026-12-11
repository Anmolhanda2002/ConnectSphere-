import { route } from "@/server/http/api";
import { authService } from "@/server/services/auth.service";

export const POST = route(
  {
    rateLimit: [
      { prefix: "resend-verification", points: 3, windowMs: 15 * 60_000, key: (ctx) => ctx.session?.userId ?? ctx.ip },
    ],
  },
  async ({ session }) => {
    await authService.resendVerification(session!.userId);
    return { ok: true };
  },
);
