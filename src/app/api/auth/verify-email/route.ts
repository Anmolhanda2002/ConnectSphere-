import { z } from "zod";
import { tokenSchema } from "@/lib/validators/auth";
import { parseJson, route } from "@/server/http/api";
import { authService } from "@/server/services/auth.service";

export const POST = route(
  { auth: false, rateLimit: [{ prefix: "verify-email", points: 20, windowMs: 15 * 60_000 }] },
  async ({ req }) => {
    const { token } = await parseJson(req, z.object({ token: tokenSchema }));
    await authService.verifyEmail(token);
    return { ok: true };
  },
);
