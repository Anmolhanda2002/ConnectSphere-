import { Schema, type Types } from "mongoose";
import { defineModel } from "./model-utils";

export type MemberRole = "owner" | "admin" | "member";
export type MemberStatus = "active" | "left" | "removed";

/**
 * Membership of a user in a conversation (private or group). For groups this
 * is also the group-membership record (role, status).
 *
 * Delivery and read receipts are stored as per-member cursors over the
 * conversation's message sequence: a message with seq S is delivered to /
 * read by this member when `lastDeliveredSeq >= S` / `lastReadSeq >= S`.
 * One small update covers any number of messages, instead of one receipt
 * document per message per member.
 */
export interface ConversationMemberDoc {
  _id: Types.ObjectId;
  conversationId: Types.ObjectId;
  userId: Types.ObjectId;
  type: "private" | "group";
  role: MemberRole;
  status: MemberStatus;
  joinedAt: Date;
  /** Messages with seq <= this are not visible (history before joining a group). */
  historyFromSeq: number;
  /** For members who left/were removed: last visible seq. */
  leftAtSeq: number | null;
  lastDeliveredSeq: number;
  lastDeliveredAt: Date | null;
  lastReadSeq: number;
  lastReadAt: Date | null;
  mutedUntil: Date | null;
  addedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const memberSchema = new Schema<ConversationMemberDoc>(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["private", "group"], required: true },
    role: { type: String, enum: ["owner", "admin", "member"], default: "member" },
    status: { type: String, enum: ["active", "left", "removed"], default: "active" },
    joinedAt: { type: Date, default: () => new Date() },
    historyFromSeq: { type: Number, default: 0 },
    leftAtSeq: { type: Number, default: null },
    lastDeliveredSeq: { type: Number, default: 0 },
    lastDeliveredAt: { type: Date, default: null },
    lastReadSeq: { type: Number, default: 0 },
    lastReadAt: { type: Date, default: null },
    mutedUntil: { type: Date, default: null },
    addedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true, versionKey: false },
);

memberSchema.index({ conversationId: 1, userId: 1 }, { unique: true });
memberSchema.index({ userId: 1, status: 1 });
memberSchema.index({ conversationId: 1, status: 1 });

export const ConversationMemberModel = defineModel<ConversationMemberDoc>("ConversationMember", memberSchema);
