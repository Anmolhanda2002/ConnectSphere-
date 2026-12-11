import { z } from "zod";
import { callService } from "@/server/services/call.service";
import { defineHandler } from "./define-handler";
import { id } from "./schemas";

const callId = id;
const sdp = z.string().min(10).max(100_000);

export const callInitiateHandler = defineHandler({
  event: "call_initiate",
  schema: z.object({ conversationId: id, media: z.enum(["audio", "video"]) }).strict(),
  handle: (payload, ctx) => callService.initiate(ctx.userId, payload.conversationId, payload.media),
});

export const callAcceptHandler = defineHandler({
  event: "call_accept",
  schema: z.object({ callId }).strict(),
  handle: (payload, ctx) => callService.accept(ctx.userId, ctx.socket.id, payload.callId),
});

export const callRejectHandler = defineHandler({
  event: "call_reject",
  schema: z.object({ callId }).strict(),
  handle: async (payload, ctx) => {
    await callService.reject(ctx.userId, ctx.socket.id, payload.callId);
    return {};
  },
});

export const callEndHandler = defineHandler({
  event: "call_end",
  schema: z.object({ callId }).strict(),
  handle: async (payload, ctx) => {
    await callService.end(ctx.userId, payload.callId);
    return {};
  },
});

export const callOfferHandler = defineHandler({
  event: "call_offer",
  schema: z.object({ callId, sdp, iceRestart: z.boolean().optional() }).strict(),
  handle: async ({ callId: cid, ...rest }, ctx) => {
    await callService.relay(ctx.userId, cid, "call_offer", rest);
    return {};
  },
});

export const callAnswerHandler = defineHandler({
  event: "call_answer",
  schema: z.object({ callId, sdp }).strict(),
  handle: async ({ callId: cid, ...rest }, ctx) => {
    await callService.relay(ctx.userId, cid, "call_answer", rest);
    return {};
  },
});

export const callIceCandidateHandler = defineHandler({
  event: "call_ice_candidate",
  schema: z
    .object({
      callId,
      candidate: z
        .object({
          candidate: z.string().max(2_000),
          sdpMid: z.string().max(64).nullable(),
          sdpMLineIndex: z.number().int().min(0).max(64).nullable(),
          usernameFragment: z.string().max(256).nullable().optional(),
        })
        .strict(),
    })
    .strict(),
  handle: async ({ callId: cid, ...rest }, ctx) => {
    await callService.relay(ctx.userId, cid, "call_ice_candidate", rest);
    return {};
  },
});

export const callStateHandler = defineHandler({
  event: "call_state",
  schema: z.object({ callId, muted: z.boolean().optional(), cameraOff: z.boolean().optional() }).strict(),
  handle: async ({ callId: cid, ...rest }, ctx) => {
    await callService.relay(ctx.userId, cid, "call_state", rest);
    return {};
  },
});

export const callHandlers = [
  callInitiateHandler,
  callAcceptHandler,
  callRejectHandler,
  callEndHandler,
  callOfferHandler,
  callAnswerHandler,
  callIceCandidateHandler,
  callStateHandler,
];
