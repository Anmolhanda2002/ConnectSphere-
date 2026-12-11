import { z } from "zod";
import { parseQuery, route } from "@/server/http/api";
import { notificationService } from "@/server/services/notification.service";

export const GET = route({}, async ({ req, session }) => {
  const { cursor } = parseQuery(req, z.object({ cursor: z.iso.datetime().optional() }));
  return notificationService.list(session!.userId, cursor);
});
