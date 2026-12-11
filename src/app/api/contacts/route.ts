import { z } from "zod";
import { objectId, parseJson, route } from "@/server/http/api";
import { userService } from "@/server/services/user.service";

export const GET = route({}, async ({ session }) => ({ contacts: await userService.listContacts(session!.userId) }));

export const POST = route({}, async ({ req, session }) => {
  const { userId } = await parseJson(req, z.object({ userId: objectId }));
  await userService.addContact(session!.userId, userId);
  return { ok: true };
});
