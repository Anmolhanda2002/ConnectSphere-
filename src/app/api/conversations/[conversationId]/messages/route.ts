import { z } from "zod";
import { objectId, parseQuery, parseWith, route } from "@/server/http/api";
import { messageService } from "@/server/services/message.service";

const query = z.object({
  before: z.coerce.number().int().positive().optional(),
  after: z.coerce.number().int().nonnegative().optional(),
  around: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/** Cursor-based history (cursors are per-conversation sequence numbers). */
export const GET = route<{ conversationId: string }>({}, async ({ req, params, session }) =>
  messageService.history(session!.userId, parseWith(objectId, params.conversationId), parseQuery(req, query)),
);
