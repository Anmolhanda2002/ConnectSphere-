import { z } from "zod";
import { receiptService } from "@/server/services/receipt.service";
import { defineHandler } from "./define-handler";
import { id, seq } from "./schemas";

/** Recipients acknowledge delivery in batches ("everything up to seq arrived"). */
export const messageDeliveredHandler = defineHandler({
  event: "message_delivered",
  schema: z.object({ items: z.array(z.object({ conversationId: id, seq })).min(1).max(200) }).strict(),
  handle: async (payload, ctx) => {
    await receiptService.markDelivered(ctx.userId, payload.items);
    return {};
  },
});

/** "I've read everything up to seq" — sent when the conversation is visible and scrolled to that point. */
export const messageReadHandler = defineHandler({
  event: "message_read",
  schema: z.object({ conversationId: id, seq }).strict(),
  handle: async (payload, ctx) => {
    await receiptService.markRead(ctx.userId, payload.conversationId, payload.seq);
    return {};
  },
});

export const receiptHandlers = [messageDeliveredHandler, messageReadHandler];
