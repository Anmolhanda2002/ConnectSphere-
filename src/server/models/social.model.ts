import { Schema, type Types } from "mongoose";
import { defineModel } from "./model-utils";

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------

export interface ContactDoc {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  contactId: Types.ObjectId;
  createdAt: Date;
}

const contactSchema = new Schema<ContactDoc>(
  {
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    contactId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
contactSchema.index({ ownerId: 1, contactId: 1 }, { unique: true });
contactSchema.index({ contactId: 1 });

export const ContactModel = defineModel<ContactDoc>("Contact", contactSchema);

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

export interface BlockedUserDoc {
  _id: Types.ObjectId;
  blockerId: Types.ObjectId;
  blockedId: Types.ObjectId;
  createdAt: Date;
}

const blockedSchema = new Schema<BlockedUserDoc>(
  {
    blockerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    blockedId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
blockedSchema.index({ blockerId: 1, blockedId: 1 }, { unique: true });
blockedSchema.index({ blockedId: 1 });

export const BlockedUserModel = defineModel<BlockedUserDoc>("BlockedUser", blockedSchema);

// ---------------------------------------------------------------------------
// Reactions & stars
// ---------------------------------------------------------------------------

export interface MessageReactionDoc {
  _id: Types.ObjectId;
  messageId: Types.ObjectId;
  conversationId: Types.ObjectId;
  userId: Types.ObjectId;
  emoji: string;
  createdAt: Date;
  updatedAt: Date;
}

const reactionSchema = new Schema<MessageReactionDoc>(
  {
    messageId: { type: Schema.Types.ObjectId, ref: "Message", required: true },
    conversationId: { type: Schema.Types.ObjectId, required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    emoji: { type: String, required: true, maxlength: 16 },
  },
  { timestamps: true, versionKey: false },
);
// One reaction per user per message.
reactionSchema.index({ messageId: 1, userId: 1 }, { unique: true });

export const MessageReactionModel = defineModel<MessageReactionDoc>("MessageReaction", reactionSchema);

export interface StarredMessageDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  messageId: Types.ObjectId;
  conversationId: Types.ObjectId;
  createdAt: Date;
}

const starSchema = new Schema<StarredMessageDoc>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    messageId: { type: Schema.Types.ObjectId, ref: "Message", required: true },
    conversationId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
starSchema.index({ userId: 1, messageId: 1 }, { unique: true });
starSchema.index({ userId: 1, createdAt: -1 });

export const StarredMessageModel = defineModel<StarredMessageDoc>("StarredMessage", starSchema);
