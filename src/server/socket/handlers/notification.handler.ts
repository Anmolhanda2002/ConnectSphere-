import { z } from "zod";
import { notificationService } from "@/server/services/notification.service";
import { defineHandler } from "./define-handler";
import { id } from "./schemas";

export const notificationReadHandler = defineHandler({
  event: "notification_read",
  schema: z
    .object({ ids: z.array(id).max(100).optional(), all: z.boolean().optional() })
    .strict()
    .refine((v) => v.all || (v.ids && v.ids.length > 0), "Provide ids or all"),
  handle: async (payload, ctx) => ({ unreadCount: await notificationService.markRead(ctx.userId, payload) }),
});

export const notificationHandlers = [notificationReadHandler];
