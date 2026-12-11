import { z } from "zod";
import { objectId, parseJson, route } from "@/server/http/api";
import { userService } from "@/server/services/user.service";

export const POST = route(
  { rateLimit: [{ prefix: "report", points: 10, windowMs: 60 * 60_000, key: (ctx) => ctx.session?.userId ?? null }] },
  async ({ req, session, ip, userAgent }) => {
    const input = await parseJson(
      req,
      z.object({ userId: objectId, reason: z.string().trim().min(3).max(1000), messageId: objectId.optional() }),
    );
    await userService.report(session!.userId, input, { ip, userAgent });
    return { ok: true };
  },
);
