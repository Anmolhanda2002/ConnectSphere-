import { z } from "zod";
import { objectId, parseQuery, route } from "@/server/http/api";
import { searchService } from "@/server/services/search.service";

const query = z.object({
  q: z.string().max(200).default(""),
  scope: z.enum(["all", "messages", "users", "conversations"]).default("all"),
  conversationId: objectId.optional(),
  senderId: objectId.optional(),
  type: z.enum(["media", "files", "audio", "links", "text", "image", "video", "voice", "document", "location", "contact"]).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
});

export const GET = route(
  { rateLimit: [{ prefix: "search", points: 60, windowMs: 60_000, key: (ctx) => ctx.session?.userId ?? null }] },
  async ({ req, session }) => {
    const q = parseQuery(req, query);
    return searchService.search(session!.userId, {
      ...q,
      from: q.from ? new Date(q.from) : undefined,
      to: q.to ? new Date(q.to) : undefined,
    });
  },
);
