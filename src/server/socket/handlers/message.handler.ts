import { z } from "zod";
import { SENDABLE_MESSAGE_TYPES } from "@/types/chat";
import { messageService } from "@/server/services/message.service";
import { defineHandler } from "./define-handler";
import { clientMessageId, id } from "./schemas";

/**
 * message_send implements the reliable-send flow:
 *  1. the client generates clientMessageId and shows the message as "sending";
 *  2. the server authenticates (handshake), checks membership/permissions,
 *     validates the payload and persists the message in MongoDB;
 *  3. only then acknowledges the sender ("sent") and emits message_new to
 *     the other participants, who acknowledge delivery separately.
 * Retrying with the same clientMessageId returns the stored message.
 */
export const messageSendHandler = defineHandler({
  event: "message_send",
  schema: z
    .object({
      clientMessageId,
      conversationId: id,
      type: z.enum(SENDABLE_MESSAGE_TYPES as [string, ...string[]]) as z.ZodType<(typeof SENDABLE_MESSAGE_TYPES)[number]>,
      text: z.string().max(4000).optional(),
      attachmentIds: z.array(id).max(10).optional(),
      replyToId: id.optional(),
      location: z
        .object({
          latitude: z.number().min(-90).max(90),
          longitude: z.number().min(-180).max(180),
          name: z.string().max(200).optional(),
        })
        .optional(),
      contact: z
        .object({ userId: id.optional(), name: z.string().trim().min(1).max(100), phone: z.string().max(30).optional() })
        .optional(),
      announcement: z.boolean().optional(),
    })
    .strict(),
  handle: (payload, ctx) => messageService.send(ctx.userId, payload),
});

export const messageEditHandler = defineHandler({
  event: "message_edit",
  schema: z.object({ messageId: id, text: z.string().max(4000) }).strict(),
  handle: async (payload, ctx) => ({ message: await messageService.edit(ctx.userId, payload.messageId, payload.text) }),
});

export const messageDeleteHandler = defineHandler({
  event: "message_delete",
  schema: z.object({ messageId: id, scope: z.enum(["me", "everyone"]) }).strict(),
  handle: async (payload, ctx) => {
    await messageService.remove(ctx.userId, payload.messageId, payload.scope, { ip: ctx.socket.handshake.address });
    return {};
  },
});

export const messageForwardHandler = defineHandler({
  event: "message_forward",
  schema: z.object({ messageId: id, conversationIds: z.array(id).min(1).max(5) }).strict(),
  handle: async (payload, ctx) => ({
    messages: await messageService.forward(ctx.userId, payload.messageId, payload.conversationIds),
  }),
});

export const messagePinHandler = defineHandler({
  event: "message_pin",
  schema: z.object({ messageId: id, pinned: z.boolean() }).strict(),
  handle: async (payload, ctx) => {
    await messageService.pin(ctx.userId, payload.messageId, payload.pinned);
    return {};
  },
});

export const messageStarHandler = defineHandler({
  event: "message_star",
  schema: z.object({ messageId: id, starred: z.boolean() }).strict(),
  handle: async (payload, ctx) => {
    await messageService.star(ctx.userId, payload.messageId, payload.starred);
    return {};
  },
});

export const messageHandlers = [
  messageSendHandler,
  messageEditHandler,
  messageDeleteHandler,
  messageForwardHandler,
  messagePinHandler,
  messageStarHandler,
];
