import { z } from "zod";
import { forbidden } from "@/server/errors";
import { emitToUsers } from "@/server/realtime/emitter";
import { conversationService } from "@/server/services/conversation.service";
import { defineHandler } from "./define-handler";
import { id } from "./schemas";

async function relayTyping(userId: string, conversationId: string, isTyping: boolean, kind: "text" | "audio") {
  // Membership comes from the Redis-cached member list: typing is a hot path.
  const members = await conversationService.getActiveMemberIds(conversationId);
  if (!members.includes(userId)) throw forbidden("Not a member of this conversation");
  emitToUsers(
    members.filter((m) => m !== userId),
    "user_typing",
    { conversationId, userId, isTyping, kind },
  );
}

/** Clients send typing_start at most every few seconds while typing; receivers expire it after ~6s. */
export const typingStartHandler = defineHandler({
  event: "typing_start",
  schema: z.object({ conversationId: id, kind: z.enum(["text", "audio"]).optional() }).strict(),
  handle: async (payload, ctx) => {
    await relayTyping(ctx.userId, payload.conversationId, true, payload.kind ?? "text");
    return {};
  },
});

export const typingStopHandler = defineHandler({
  event: "typing_stop",
  schema: z.object({ conversationId: id }).strict(),
  handle: async (payload, ctx) => {
    await relayTyping(ctx.userId, payload.conversationId, false, "text");
    return {};
  },
});

export const typingHandlers = [typingStartHandler, typingStopHandler];
