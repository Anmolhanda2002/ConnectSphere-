import { Types } from "mongoose";
import { oid } from "@/server/dto";
import { ConversationMemberModel } from "@/server/models/conversation-member.model";
import { ConversationModel } from "@/server/models/conversation.model";
import { emitToUsers } from "@/server/realtime/emitter";
import { conversationService } from "@/server/services/conversation.service";
import type { ReceiptPayload } from "@/types/socket";

/**
 * Delivery and read receipts as per-member cursors (see ConversationMember).
 * Cursors only move forward ($max), so out-of-order or repeated
 * acknowledgements are harmless, and a single update can acknowledge any
 * number of messages (batched receipts).
 */
export const receiptService = {
  async markDelivered(userId: string, items: Array<{ conversationId: string; seq: number }>): Promise<void> {
    const latest = new Map<string, number>();
    for (const item of items) {
      if (!Types.ObjectId.isValid(item.conversationId)) continue;
      latest.set(item.conversationId, Math.max(latest.get(item.conversationId) ?? 0, item.seq));
    }
    for (const [conversationId, seq] of latest) {
      const conversation = await ConversationModel.findById(conversationId, { lastSeq: 1 }).lean();
      if (!conversation) continue;
      // Never acknowledge messages that don't exist yet.
      const capped = Math.min(seq, conversation.lastSeq);
      const updated = await ConversationMemberModel.findOneAndUpdate(
        { conversationId: oid(conversationId), userId: oid(userId), status: "active", lastDeliveredSeq: { $lt: capped } },
        { $set: { lastDeliveredSeq: capped, lastDeliveredAt: new Date() } },
      ).lean();
      if (updated) await this.broadcast(conversationId, userId, "message_delivered");
    }
  },

  async markRead(userId: string, conversationId: string, seq: number): Promise<void> {
    const { conversation } = await conversationService.requireActiveMember(conversationId, userId);
    const capped = Math.min(seq, conversation.lastSeq);
    const now = new Date();
    const updated = await ConversationMemberModel.findOneAndUpdate(
      { conversationId: conversation._id, userId: oid(userId), lastReadSeq: { $lt: capped } },
      {
        $set: { lastReadSeq: capped, lastReadAt: now },
        // Reading implies delivery.
        $max: { lastDeliveredSeq: capped },
      },
    ).lean();
    if (updated) await this.broadcast(conversationId, userId, "conversation_read");
  },

  /** Sends one member's cursors plus the conversation-wide minimums to every active member. */
  async broadcast(conversationId: string, userId: string, event: "message_delivered" | "conversation_read"): Promise<void> {
    const cid = oid(conversationId);
    const [member, aggregate] = await Promise.all([
      ConversationMemberModel.findOne({ conversationId: cid, userId: oid(userId) }, { lastReadSeq: 1, lastDeliveredSeq: 1 }).lean(),
      ConversationMemberModel.aggregate<{ read: number; delivered: number }>([
        { $match: { conversationId: cid, status: "active" } },
        { $group: { _id: null, read: { $min: "$lastReadSeq" }, delivered: { $min: "$lastDeliveredSeq" } } },
      ]),
    ]);
    if (!member) return;
    const payload: ReceiptPayload = {
      conversationId,
      userId,
      lastReadSeq: member.lastReadSeq,
      lastDeliveredSeq: member.lastDeliveredSeq,
      readUpTo: aggregate[0]?.read ?? 0,
      deliveredUpTo: aggregate[0]?.delivered ?? 0,
    };
    emitToUsers(await conversationService.getActiveMemberIds(conversationId), event, payload);
  },
};
