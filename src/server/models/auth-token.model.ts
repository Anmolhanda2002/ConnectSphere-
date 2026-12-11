import { Schema, type Types } from "mongoose";
import { defineModel } from "./model-utils";

export type AuthTokenPurpose = "email_verify" | "password_reset";

/** Single-use e-mail verification and password-reset tokens (stored hashed). */
export interface AuthTokenDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  purpose: AuthTokenPurpose;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

const authTokenSchema = new Schema<AuthTokenDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    purpose: { type: String, enum: ["email_verify", "password_reset"], required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

authTokenSchema.index({ tokenHash: 1 }, { unique: true });
authTokenSchema.index({ userId: 1, purpose: 1 });
authTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AuthTokenModel = defineModel<AuthTokenDoc>("AuthToken", authTokenSchema);
