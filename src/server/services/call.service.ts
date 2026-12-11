import { Types } from "mongoose";
import { getLogger } from "@/lib/logger";
import { getRedis } from "@/lib/redis/client";
import { getEnv } from "@/server/config/env";
import { REDIS_KEY_PREFIX } from "@/server/config/constants";
import { loadUserSummaries, oid } from "@/server/dto";
import { AppError, badRequest, forbidden, notFound } from "@/server/errors";
import { CallHistoryModel, type CallHistoryDoc } from "@/server/models/call-history.model";
import { UserModel } from "@/server/models/user.model";
import { emitToUser, emitToUsers } from "@/server/realtime/emitter";
import { presenceService } from "@/server/realtime/presence";
import { conversationService } from "@/server/services/conversation.service";
import { notificationService } from "@/server/services/notification.service";
import { userService } from "@/server/services/user.service";
import { getSocketServer } from "@/server/socket/socket-registry";
import { rooms } from "@/server/socket/socket-rooms";
import type { CallDTO, CallMedia } from "@/types/chat";
import type { RTCIceServerLike } from "@/types/socket";

/**
 * One-to-one call signalling. Socket.IO carries only control messages
 * (invite, accept, SDP offers/answers, ICE candidates); audio and video flow
 * peer-to-peer over WebRTC, relayed through TURN when a direct path fails.
 *
 * Live call state lives in Redis so any instance can handle any step;
 * CallHistory in MongoDB is the permanent record.
 */

export const RING_TIMEOUT_MS = 45_000;
export const RECONNECT_GRACE_MS = 30_000;
const CALL_TTL_MS = 4 * 60 * 60 * 1000;
const RINGING_TTL_MS = RING_TIMEOUT_MS + 15_000;

interface LiveCall {
  callId: string;
  conversationId: string;
  callerId: string;
  calleeId: string;
  media: CallMedia;
  status: "ringing" | "ongoing";
  startedAt: number;
  answeredAt: number;
}

const callKey = (callId: string) => `${REDIS_KEY_PREFIX}call:${callId}`;

async function loadCall(callId: string): Promise<LiveCall | null> {
  if (!Types.ObjectId.isValid(callId)) return null;
  const raw = await getRedis().get(callKey(callId));
  return raw ? (JSON.parse(raw) as LiveCall) : null;
}

async function saveCall(call: LiveCall, ttlMs: number): Promise<void> {
  await getRedis().set(callKey(call.callId), JSON.stringify(call), "PX", ttlMs);
}

export function getIceServers(): RTCIceServerLike[] {
  const env = getEnv();
  const servers: RTCIceServerLike[] = [];
  const stun = env.STUN_URLS.split(",").map((s) => s.trim()).filter(Boolean);
  if (stun.length) servers.push({ urls: stun });
  if (env.TURN_URL) {
    servers.push({
      urls: env.TURN_URL.split(",").map((s) => s.trim()).filter(Boolean),
      username: env.TURN_USERNAME,
      credential: env.TURN_CREDENTIAL,
    });
  }
  return servers;
}

function participant(call: LiveCall, userId: string): "caller" | "callee" {
  if (call.callerId === userId) return "caller";
  if (call.calleeId === userId) return "callee";
  throw notFound("Call");
}

const ringTimers = new Map<string, NodeJS.Timeout>();

export const callService = {
  async initiate(userId: string, conversationId: string, media: CallMedia): Promise<{ callId: string; iceServers: RTCIceServerLike[] }> {
    const { conversation } = await conversationService.requireActiveMember(conversationId, userId);
    if (conversation.type !== "private") throw badRequest("Calls are available in one-to-one chats");
    const calleeId = conversation.participantIds.map(String).find((id) => id !== userId)!;
    if (await userService.isBlockedEitherWay(userId, calleeId)) throw forbidden("You can't call this person");
    const callee = await UserModel.findOne({ _id: oid(calleeId), deletedAt: null }, { _id: 1 }).lean();
    if (!callee) throw forbidden("This account no longer exists");
    if (await presenceService.getActiveCall(userId)) throw new AppError("CONFLICT", "You're already in a call");

    const history = await CallHistoryModel.create({
      conversationId: conversation._id,
      callerId: oid(userId),
      calleeId: oid(calleeId),
      media,
      status: "ringing",
    });
    const callId = history._id.toString();

    if (await presenceService.getActiveCall(calleeId)) {
      await CallHistoryModel.updateOne({ _id: history._id }, { $set: { status: "busy", endedAt: new Date(), endReason: "busy" } });
      emitToUser(userId, "call_busy", { callId });
      throw new AppError("CONFLICT", "They're on another call");
    }

    const call: LiveCall = { callId, conversationId, callerId: userId, calleeId, media, status: "ringing", startedAt: Date.now(), answeredAt: 0 };
    await saveCall(call, RINGING_TTL_MS);
    await Promise.all([presenceService.setInCall(userId, callId, RINGING_TTL_MS), presenceService.setInCall(calleeId, callId, RINGING_TTL_MS)]);

    const users = await loadUserSummaries([userId]);
    emitToUser(calleeId, "call_incoming", { callId, conversationId, media, caller: users.get(userId)! });

    const timer = setTimeout(() => {
      ringTimers.delete(callId);
      this.finish(callId, "missed", "no_answer", null).catch((err: unknown) => getLogger().error({ err, callId }, "Ring timeout failed"));
    }, RING_TIMEOUT_MS);
    timer.unref();
    ringTimers.set(callId, timer);
    return { callId, iceServers: getIceServers() };
  },

  async accept(userId: string, socketId: string, callId: string): Promise<{ iceServers: RTCIceServerLike[] }> {
    const call = await loadCall(callId);
    if (!call || participant(call, userId) !== "callee") throw notFound("Call");
    if (call.status !== "ringing") throw new AppError("CONFLICT", "This call was already answered");
    this.clearRingTimer(callId);
    call.status = "ongoing";
    call.answeredAt = Date.now();
    await saveCall(call, CALL_TTL_MS);
    await Promise.all([presenceService.setInCall(call.callerId, callId), presenceService.setInCall(call.calleeId, callId)]);
    await CallHistoryModel.updateOne({ _id: oid(callId) }, { $set: { status: "ongoing", answeredAt: new Date(call.answeredAt) } });

    emitToUser(call.callerId, "call_accepted", { callId });
    // Stop ringing on the callee's other devices.
    getSocketServer()?.to(rooms.user(userId)).except(socketId).emit("call_answered_elsewhere", { callId });
    return { iceServers: getIceServers() };
  },

  async reject(userId: string, socketId: string, callId: string): Promise<void> {
    const call = await loadCall(callId);
    if (!call || participant(call, userId) !== "callee") throw notFound("Call");
    if (call.status !== "ringing") return this.end(userId, callId);
    emitToUser(call.callerId, "call_rejected", { callId });
    getSocketServer()?.to(rooms.user(userId)).except(socketId).emit("call_answered_elsewhere", { callId });
    await this.finish(callId, "rejected", "rejected", userId);
  },

  async end(userId: string, callId: string): Promise<void> {
    const call = await loadCall(callId);
    if (!call) return;
    const role = participant(call, userId);
    if (call.status === "ringing") {
      await this.finish(callId, role === "caller" ? "cancelled" : "rejected", role === "caller" ? "cancelled" : "rejected", userId);
      return;
    }
    await this.finish(callId, "completed", "hangup", userId);
  },

  /** Records the final state, notifies both sides and frees them for new calls. */
  async finish(callId: string, status: CallHistoryDoc["status"], reason: string, endedBy: string | null): Promise<void> {
    this.clearRingTimer(callId);
    const call = await loadCall(callId);
    if (!call) return;
    await getRedis().del(callKey(callId));
    const endedAt = new Date();
    const durationSec = call.answeredAt ? Math.round((endedAt.getTime() - call.answeredAt) / 1000) : 0;
    await CallHistoryModel.updateOne(
      { _id: oid(callId) },
      { $set: { status, endedAt, durationSec, endReason: reason, endedBy: endedBy ? oid(endedBy) : null } },
    );
    await Promise.all([presenceService.setInCall(call.callerId, null), presenceService.setInCall(call.calleeId, null)]);
    emitToUsers([call.callerId, call.calleeId], "call_ended", { callId, reason, durationSec });

    if (status === "missed" || status === "cancelled") {
      const users = await loadUserSummaries([call.callerId]);
      await notificationService.create([call.calleeId], {
        type: "missed_call",
        actorId: call.callerId,
        conversationId: call.conversationId,
        referenceId: callId,
        text: `Missed ${call.media === "video" ? "video" : "voice"} call from ${users.get(call.callerId)?.name ?? "someone"}`,
      });
    }
  },

  clearRingTimer(callId: string): void {
    const timer = ringTimers.get(callId);
    if (timer) clearTimeout(timer);
    ringTimers.delete(callId);
  },

  /**
   * Forwards a signalling message to the other participant. Delivery goes to
   * the peer's user room, so it survives a socket reconnect; devices that
   * aren't part of the call ignore unknown call ids.
   */
  async relay(
    userId: string,
    callId: string,
    event: "call_offer" | "call_answer" | "call_ice_candidate" | "call_state",
    payload: Record<string, unknown>,
  ): Promise<void> {
    const call = await loadCall(callId);
    if (!call) throw notFound("Call");
    const role = participant(call, userId);
    if (call.status !== "ongoing") throw badRequest("The call hasn't been answered yet");
    const peer = role === "caller" ? call.calleeId : call.callerId;
    emitToUser(peer, event, { callId, ...payload } as never);
  },

  /**
   * A socket closed. If the user has no remaining connection after a grace
   * period (enough to reconnect after a network blip), end their call.
   */
  async handleDisconnect(userId: string): Promise<void> {
    const callId = await presenceService.getActiveCall(userId);
    if (!callId) return;
    const timer = setTimeout(() => {
      void (async () => {
        const io = getSocketServer();
        const sockets = io ? await io.in(rooms.user(userId)).fetchSockets() : [];
        if (sockets.length === 0) await this.finish(callId, "failed", "connection_lost", userId);
      })().catch((err: unknown) => getLogger().error({ err, callId }, "Call disconnect handling failed"));
    }, RECONNECT_GRACE_MS);
    timer.unref();
  },

  async history(userId: string, cursor?: string): Promise<{ items: CallDTO[]; nextCursor: string | null }> {
    const filter: Record<string, unknown> = { $or: [{ callerId: oid(userId) }, { calleeId: oid(userId) }] };
    if (cursor) filter.startedAt = { $lt: new Date(cursor) };
    const rows = await CallHistoryModel.find(filter).sort({ startedAt: -1 }).limit(31).lean<CallHistoryDoc[]>();
    const page = rows.slice(0, 30);
    const peers = await loadUserSummaries(page.map((c) => (c.callerId.toString() === userId ? c.calleeId : c.callerId).toString()));
    return {
      items: page.map((c) => {
        const outgoing = c.callerId.toString() === userId;
        return {
          id: c._id.toString(),
          conversationId: c.conversationId.toString(),
          media: c.media,
          status: c.status,
          direction: outgoing ? "outgoing" : "incoming",
          peer: peers.get((outgoing ? c.calleeId : c.callerId).toString())!,
          startedAt: c.startedAt.toISOString(),
          answeredAt: c.answeredAt?.toISOString() ?? null,
          endedAt: c.endedAt?.toISOString() ?? null,
          durationSec: c.durationSec,
        };
      }),
      nextCursor: rows.length > 30 ? page.at(-1)!.startedAt.toISOString() : null,
    };
  },
};
