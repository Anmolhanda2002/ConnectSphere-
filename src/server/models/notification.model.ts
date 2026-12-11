import { Schema, type Types } from "mongoose";
import { NOTIFICATION_TYPES, type NotificationType } from "@/types/chat";
import { defineModel } from "./model-utils";

export interface NotificationDoc {
  _id: Types.ObjectId;
  recipientId: Types.ObjectId;
  actorId: Types.ObjectId | null;
  type: NotificationType;
  /** The thing the notification is about (message, call, conversation…). */
  referenceId: Types.ObjectId | null;
  conversationId: Types.ObjectId | null;
  text: string;
  readAt: Date | null;
  createdAt: Date;
}

const notificationSchema = new Schema<NotificationDoc>(
  {
    recipientId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    referenceId: { type: Schema.Types.ObjectId, default: null },
    conversationId: { type: Schema.Types.ObjectId, default: null },
    text: { type: String, default: "", maxlength: 300 },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, readAt: 1 });
// Keep 90 days of history.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });

export const NotificationModel = defineModel<NotificationDoc>("Notification", notificationSchema);
