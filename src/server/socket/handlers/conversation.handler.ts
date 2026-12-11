import { z } from "zod";
import { conversationService } from "@/server/services/conversation.service";
import { defineHandler } from "./define-handler";
import { id } from "./schemas";

/** Opens (or returns the existing) one-to-one conversation with a user. */
export const conversationCreateHandler = defineHandler({
  event: "conversation_create",
  schema: z.object({ userId: id }).strict(),
  handle: async (payload, ctx) => ({ conversation: await conversationService.getOrCreatePrivate(ctx.userId, payload.userId) }),
});

export const conversationMuteHandler = defineHandler({
  event: "conversation_mute",
  schema: z.object({ conversationId: id, until: z.iso.datetime().nullable() }).strict(),
  handle: async (payload, ctx) => {
    await conversationService.mute(ctx.userId, payload.conversationId, payload.until ? new Date(payload.until) : null);
    return {};
  },
});

export const conversationHandlers = [conversationCreateHandler, conversationMuteHandler];
