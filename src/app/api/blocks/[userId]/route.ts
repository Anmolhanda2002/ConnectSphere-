import { objectId, parseWith, route } from "@/server/http/api";
import { userService } from "@/server/services/user.service";

export const DELETE = route<{ userId: string }>({}, async ({ params, session, ip, userAgent }) => {
  await userService.unblock(session!.userId, parseWith(objectId, params.userId), { ip, userAgent });
  return { ok: true };
});
