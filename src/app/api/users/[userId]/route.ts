import { objectId, parseWith, route } from "@/server/http/api";
import { userService } from "@/server/services/user.service";

export const GET = route<{ userId: string }>({}, async ({ params, session }) => ({
  user: await userService.getProfile(session!.userId, parseWith(objectId, params.userId)),
}));
