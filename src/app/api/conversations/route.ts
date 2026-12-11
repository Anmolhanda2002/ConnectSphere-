import { z } from "zod";
import { parseQuery, route } from "@/server/http/api";
import { conversationService } from "@/server/services/conversation.service";

export const GET = route({}, async ({ req, session }) => {
  const q = parseQuery(req, z.object({ cursor: z.iso.datetime().optional(), limit: z.coerce.number().int().min(1).max(100).optional() }));
  return conversationService.list(session!.userId, q);
});
