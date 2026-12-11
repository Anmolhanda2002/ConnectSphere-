import { Schema, type Types } from "mongoose";
import { defineModel } from "./model-utils";

export type GroupPolicy = "all" | "admins";

export interface GroupSettings {
  /** "admins" turns the group into an announcement-only group. */
  sendPolicy: GroupPolicy;
  editInfoPolicy: GroupPolicy;
  addMembersPolicy: GroupPolicy;
}

export interface GroupDoc {
  _id: Types.ObjectId;
  conversationId: Types.ObjectId;
  name: string;
  description: string;
  avatarAttachmentId: Types.ObjectId | null;
  ownerId: Types.ObjectId;
  settings: GroupSettings;
  inviteCode: string | null;
  memberCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const groupSchema = new Schema<GroupDoc>(
  {
    conversationId: { type: Schema.Types.ObjectId, ref: "Conversation", required: true },
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    description: { type: String, default: "", maxlength: 500 },
    avatarAttachmentId: { type: Schema.Types.ObjectId, ref: "Attachment", default: null },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    settings: {
      sendPolicy: { type: String, enum: ["all", "admins"], default: "all" },
      editInfoPolicy: { type: String, enum: ["all", "admins"], default: "admins" },
      addMembersPolicy: { type: String, enum: ["all", "admins"], default: "admins" },
    },
    inviteCode: { type: String, default: null },
    memberCount: { type: Number, default: 0 },
  },
  { timestamps: true, versionKey: false },
);

groupSchema.index({ conversationId: 1 }, { unique: true });
groupSchema.index({ inviteCode: 1 }, { unique: true, partialFilterExpression: { inviteCode: { $type: "string" } } });

export const GroupModel = defineModel<GroupDoc>("Group", groupSchema);
