import { z } from "zod";
import { defineHandler } from "./define-handler";

/** Application-level ping: verifies auth, routing and acks end to end, and measures RTT. */
export const systemPingHandler = defineHandler({
  event: "system_ping",
  schema: z.object({ sentAt: z.number().int().nonnegative() }).strict(),
  async handle(payload, ctx) {
    return { sentAt: payload.sentAt, serverTime: Date.now(), instanceId: ctx.instanceId };
  },
});
