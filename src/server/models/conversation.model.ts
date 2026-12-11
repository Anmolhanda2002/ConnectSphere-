import { Schema, type Types } from "mongoose";
import type { MessageType } from "@/types/chat";
import { defineModel } from "./model-utils";

export interface LastMessageSnapshot {
  messageId: Types.ObjectId;
  seq: number;
  senderId: Types.ObjectId | null;
  type: MessageType;
  preview: string;
  createdAt: Date;
  deleted: boolean;
}

export interface ConversationDoc {
  _id: Types.ObjectId;
  type: "private" | "group";
  /** Private chats only: the two participants (bounded, never grows). */
  participantIds: Types.ObjectId[];
  /** Private chats only: "<smallerId>:<largerId>", unique, so a pair has one conversation. */
  privateKey: string | null;
  groupId: Types.ObjectId | null;
  /** Highest message sequence number allocated in this conversation. */
  lastSeq: number;
  lastMessage: LastMessageSnapshot | null;
  lastActivityAt: Date;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const lastMessageSchema = new Schema<LastMessageSnapshot>(
  {
    messageId: { type: Schema.Types.ObjectId, required: true },
    seq: { type: Number, required: true },
    senderId: { type: Schema.Types.ObjectId, default: null },
    type: { type: String, required: true },
    preview: { type: String, default: "", maxlength: 200 },
    createdAt: { type: Date, required: true },
    deleted: { type: Boolean, default: false },
  },
  { _id: false },
);

const conversationSchema = new Schema<ConversationDoc>(
  {
    type: { type: String, enum: ["private", "group"], required: true },
    participantIds: { type: [Schema.Types.ObjectId], default: [] },
    privateKey: { type: String, default: null },
    groupId: { type: Schema.Types.ObjectId, ref: "Group", default: null },
    lastSeq: { type: Number, default: 0 },
    lastMessage: { type: lastMessageSchema, default: null },
    lastActivityAt: { type: Date, default: () => new Date() },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true, versionKey: false },
);

conversationSchema.index(
  { privateKey: 1 },
  { unique: true, partialFilterExpression: { privateKey: { $type: "string" } } },
);
conversationSchema.index({ lastActivityAt: -1 });

export const ConversationModel = defineModel<ConversationDoc>("Conversation", conversationSchema);
