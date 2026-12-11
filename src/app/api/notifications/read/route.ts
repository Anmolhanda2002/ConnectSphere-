import { z } from "zod";
import { objectId, parseJson, route } from "@/server/http/api";
import { notificationService } from "@/server/services/notification.service";

export const POST = route({}, async ({ req, session }) => {
  const input = await parseJson(req, z.object({ ids: z.array(objectId).max(100).optional(), all: z.boolean().optional() }));
  return { unreadCount: await notificationService.markRead(session!.userId, input) };
});
