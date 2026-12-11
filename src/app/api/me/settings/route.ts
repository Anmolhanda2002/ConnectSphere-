import { settingsSchema } from "@/lib/validators/auth";
import { parseJson, route } from "@/server/http/api";
import { userService } from "@/server/services/user.service";

export const GET = route({}, async ({ session }) => ({ settings: await userService.getSettings(session!.userId) }));

export const PATCH = route({}, async ({ req, session }) => {
  const input = await parseJson(req, settingsSchema);
  return { settings: await userService.updateSettings(session!.userId, input) };
});
