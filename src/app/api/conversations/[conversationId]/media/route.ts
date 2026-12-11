import { z } from "zod";
import { objectId, parseQuery, parseWith, route } from "@/server/http/api";
import { messageService } from "@/server/services/message.service";

export const GET = route<{ conversationId: string }>({}, async ({ req, params, session }) => {
  const q = parseQuery(
    req,
    z.object({ kind: z.enum(["media", "files", "audio", "links"]).default("media"), before: z.coerce.number().int().positive().optional() }),
  );
  return messageService.media(session!.userId, parseWith(objectId, params.conversationId), q.kind, q.before);
});
