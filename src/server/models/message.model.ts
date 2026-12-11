import { Schema, type Types } from "mongoose";
import { MESSAGE_TYPES, type MessageType, type SystemEvent } from "@/types/chat";
import { defineModel } from "./model-utils";

export interface ReplySnapshot {
  messageId: Types.ObjectId;
  seq: number;
  senderId: Types.ObjectId | null;
  type: MessageType;
  preview: string;
  deleted: boolean;
}

export interface MessageDoc {
  _id: Types.ObjectId;
  conversationId: Types.ObjectId;
  /** Per-conversation, gap-tolerant, strictly increasing order. */
  seq: number;
  senderId: Types.ObjectId | null;
  /** Client-generated idempotency key; unique per sender. */
  clientMessageId: string | null;
  type: MessageType;
  text: string;
  attachmentIds: Types.ObjectId[];
  location: { latitude: number; longitude: number; name: string } | null;
  contact: { userId: Types.ObjectId | null; name: string; phone: string | null } | null;
  system: { event: SystemEvent; actorId: Types.ObjectId | null; targetIds: Types.ObjectId[]; value: string } | null;
  replyTo: ReplySnapshot | null;
  forwarded: boolean;
  forwardedFromMessageId: Types.ObjectId | null;
  /** emoji → count; who reacted is in the MessageReaction collection. */
  reactionCounts: Map<string, number>;
  announcement: boolean;
  editedAt: Date | null;
  editHistory: Array<{ text: string; editedAt: Date }>;
  deletedAt: Date | null;
  deletedBy: Types.ObjectId | null;
  /** "Delete for me": users who hid this message (bounded by conversation size). */
  hiddenFor: Types.ObjectId[];
  pinnedAt: Date | null;
  pinnedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const messageSchema = new Schema<MessageDoc>(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    seq: { type: Number, required: true },
    senderId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    clientMessageId: { type: String, default: null, maxlength: 64 },
    type: { type: String, enum: MESSAGE_TYPES, required: true },
    text: { type: String, default: "", maxlength: 4000 },
    attachmentIds: { type: [Schema.Types.ObjectId], default: [] },
    location: {
      type: new Schema(
        {
          latitude: { type: Number, required: true, min: -90, max: 90 },
          longitude: { type: Number, required: true, min: -180, max: 180 },
          name: { type: String, default: "", maxlength: 200 },
        },
        { _id: false },
      ),
      default: null,
    },
    contact: {
      type: new Schema(
        {
          userId: { type: Schema.Types.ObjectId, default: null },
          name: { type: String, required: true, maxlength: 100 },
          phone: { type: String, default: null, maxlength: 30 },
        },
        { _id: false },
      ),
      default: null,
    },
    system: {
      type: new Schema(
        {
          event: { type: String, required: true },
          actorId: { type: Schema.Types.ObjectId, default: null },
          targetIds: { type: [Schema.Types.ObjectId], default: [] },
          value: { type: String, default: "", maxlength: 200 },
        },
        { _id: false },
      ),
      default: null,
    },
    replyTo: {
      type: new Schema(
        {
          messageId: { type: Schema.Types.ObjectId, required: true },
          seq: { type: Number, default: 0 },
          senderId: { type: Schema.Types.ObjectId, default: null },
          type: { type: String, required: true },
          preview: { type: String, default: "", maxlength: 200 },
          deleted: { type: Boolean, default: false },
        },
        { _id: false },
      ),
      default: null,
    },
    forwarded: { type: Boolean, default: false },
    forwardedFromMessageId: { type: Schema.Types.ObjectId, default: null },
    reactionCounts: { type: Map, of: Number, default: () => new Map() },
    announcement: { type: Boolean, default: false },
    editedAt: { type: Date, default: null },
    editHistory: {
      type: [new Schema({ text: String, editedAt: Date }, { _id: false })],
      default: [],
    },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, default: null },
    hiddenFor: { type: [Schema.Types.ObjectId], default: [] },
    pinnedAt: { type: Date, default: null },
    pinnedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, versionKey: false },
);

// History pagination and ordering.
messageSchema.index({ conversationId: 1, seq: -1 }, { unique: true });
// Idempotent sends: one message per (sender, clientMessageId).
messageSchema.index(
  { senderId: 1, clientMessageId: 1 },
  { unique: true, partialFilterExpression: { clientMessageId: { $type: "string" } } },
);
// Shared media / files tabs.
messageSchema.index({ conversationId: 1, type: 1, seq: -1 });
// Pinned messages.
messageSchema.index({ conversationId: 1, pinnedAt: -1 }, { partialFilterExpression: { pinnedAt: { $type: "date" } } });
// Full-text search (always combined with an authorised conversation filter).
messageSchema.index({ text: "text" }, { default_language: "none" });
messageSchema.index({ "replyTo.messageId": 1 }, { sparse: true });

export const MessageModel = defineModel<MessageDoc>("Message", messageSchema);
