import { Schema, type Types } from "mongoose";
import { ATTACHMENT_KINDS, type AttachmentKind } from "@/types/chat";
import { defineModel } from "./model-utils";

export type AttachmentPurpose = "message" | "avatar" | "group_avatar";
export type AttachmentStatus = "pending" | "ready" | "rejected";

/** Metadata for a file stored in object storage (the bytes never touch MongoDB). */
export interface AttachmentDoc {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  purpose: AttachmentPurpose;
  kind: AttachmentKind;
  status: AttachmentStatus;
  storageKey: string;
  thumbnailKey: string | null;
  fileName: string;
  mimeType: string;
  size: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  waveform: number[];
  /** Conversations whose members may download this file (grows on forward). */
  conversationIds: Types.ObjectId[];
  /** Set while pending; a TTL index removes abandoned uploads. */
  pendingExpiresAt: Date | null;
  rejectedReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const attachmentSchema = new Schema<AttachmentDoc>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    purpose: { type: String, enum: ["message", "avatar", "group_avatar"], required: true },
    kind: { type: String, enum: ATTACHMENT_KINDS, required: true },
    status: { type: String, enum: ["pending", "ready", "rejected"], default: "pending" },
    storageKey: { type: String, required: true },
    thumbnailKey: { type: String, default: null },
    fileName: { type: String, required: true, maxlength: 255 },
    mimeType: { type: String, required: true, maxlength: 127 },
    size: { type: Number, required: true, min: 1 },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    durationMs: { type: Number, default: null },
    waveform: { type: [Number], default: [] },
    conversationIds: { type: [Schema.Types.ObjectId], default: [] },
    pendingExpiresAt: { type: Date, default: null },
    rejectedReason: { type: String, default: null },
  },
  { timestamps: true, versionKey: false },
);

attachmentSchema.index({ ownerId: 1, createdAt: -1 });
attachmentSchema.index({ pendingExpiresAt: 1 }, { expireAfterSeconds: 0 });

export const AttachmentModel = defineModel<AttachmentDoc>("Attachment", attachmentSchema);
