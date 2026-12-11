import { z } from "zod";
import { messageService } from "@/server/services/message.service";
import { defineHandler } from "./define-handler";
import { id } from "./schemas";

/** Sets (or clears, with `emoji: null`) the caller's single reaction on a message. */
export const messageReactionHandler = defineHandler({
  event: "message_reaction",
  schema: z.object({ messageId: id, emoji: z.string().min(1).max(16).nullable() }).strict(),
  handle: (payload, ctx) => messageService.react(ctx.userId, payload.messageId, payload.emoji),
});

export const reactionHandlers = [messageReactionHandler];
