import { z } from "zod";
import { objectId, parseJson, route } from "@/server/http/api";
import { userService } from "@/server/services/user.service";

export const GET = route({}, async ({ session }) => ({ users: await userService.listBlocked(session!.userId) }));

export const POST = route({}, async ({ req, session, ip, userAgent }) => {
  const { userId } = await parseJson(req, z.object({ userId: objectId }));
  await userService.block(session!.userId, userId, { ip, userAgent });
  return { ok: true };
});
