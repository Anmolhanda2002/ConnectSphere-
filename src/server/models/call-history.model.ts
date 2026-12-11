import { Schema, type Types } from "mongoose";
import { CALL_STATUSES, type CallMedia, type CallStatus } from "@/types/chat";
import { defineModel } from "./model-utils";

export interface CallHistoryDoc {
  _id: Types.ObjectId;
  conversationId: Types.ObjectId;
  callerId: Types.ObjectId;
  calleeId: Types.ObjectId;
  media: CallMedia;
  status: CallStatus;
  startedAt: Date;
  answeredAt: Date | null;
  endedAt: Date | null;
  durationSec: number;
  endReason: string | null;
  endedBy: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const callSchema = new Schema<CallHistoryDoc>(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    callerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    calleeId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    media: { type: String, enum: ["audio", "video"], required: true },
    status: { type: String, enum: CALL_STATUSES, default: "ringing" },
    startedAt: { type: Date, default: () => new Date() },
    answeredAt: { type: Date, default: null },
    endedAt: { type: Date, default: null },
    durationSec: { type: Number, default: 0 },
    endReason: { type: String, default: null },
    endedBy: { type: Schema.Types.ObjectId, default: null },
  },
  { timestamps: true, versionKey: false },
);

callSchema.index({ callerId: 1, startedAt: -1 });
callSchema.index({ calleeId: 1, startedAt: -1 });

export const CallHistoryModel = defineModel<CallHistoryDoc>("CallHistory", callSchema);
