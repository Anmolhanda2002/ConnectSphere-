import { Schema, type Types } from "mongoose";
import { defineModel } from "./model-utils";

export interface UserDoc {
  _id: Types.ObjectId;
  name: string;
  /** Lower-cased copy of `name` used for prefix search. */
  searchName: string;
  username: string;
  email: string;
  emailVerifiedAt: Date | null;
  passwordHash: string;
  avatarAttachmentId: Types.ObjectId | null;
  bio: string;
  phone: string | null;
  statusMessage: string;
  /**
   * Updated when the user's last connection closes. Online status itself is
   * live state kept in Redis (see server/realtime/presence.ts), not stored here.
   */
  lastSeenAt: Date | null;
  deactivatedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
    searchName: { type: String, required: true },
    username: { type: String, required: true, lowercase: true, trim: true, minlength: 3, maxlength: 30 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    emailVerifiedAt: { type: Date, default: null },
    passwordHash: { type: String, required: true, select: false },
    avatarAttachmentId: { type: Schema.Types.ObjectId, ref: "Attachment", default: null },
    bio: { type: String, default: "", maxlength: 200 },
    phone: { type: String, default: null, maxlength: 20 },
    statusMessage: { type: String, default: "", maxlength: 100 },
    lastSeenAt: { type: Date, default: null },
    deactivatedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, versionKey: false },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ username: 1 }, { unique: true });
userSchema.index({ searchName: 1 });

userSchema.pre("validate", function setSearchName() {
  if (this.isModified("name") || !this.searchName) this.searchName = (this.name ?? "").toLowerCase();
});

export const UserModel = defineModel<UserDoc>("User", userSchema);
