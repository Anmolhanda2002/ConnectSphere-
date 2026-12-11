import { z } from "zod";
import { presenceService } from "@/server/realtime/presence";
import { defineHandler } from "./define-handler";
import { id } from "./schemas";

/**
 * Subscribes to presence updates for the given users. The server decides,
 * per target, what this viewer may see (privacy settings, contacts, blocks)
 * and joins the socket to the matching presence room only.
 */
export const presenceSubscribeHandler = defineHandler({
  event: "presence_subscribe",
  schema: z.object({ userIds: z.array(id).max(200) }).strict(),
  handle: async (payload, ctx) => ({ presences: await presenceService.subscribe(ctx.socket, payload.userIds) }),
});

export const presenceUnsubscribeHandler = defineHandler({
  event: "presence_unsubscribe",
  schema: z.object({ userIds: z.array(id).max(200) }).strict(),
  handle: async (payload, ctx) => {
    presenceService.unsubscribe(ctx.socket, payload.userIds);
    return {};
  },
});

export const presenceHandlers = [presenceSubscribeHandler, presenceUnsubscribeHandler];
