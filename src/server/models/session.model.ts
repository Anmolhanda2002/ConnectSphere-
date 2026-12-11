import mongoose, { Schema, type InferSchemaType, type Model, type Types } from "mongoose";

/**
 * An authenticated browser/device session.
 *
 * Only an HMAC of the session token is stored (see `lib/auth/session-token`).
 * Expired sessions are removed by a TTL index; revoked sessions are kept until
 * expiry so security tooling can list recent sign-outs.
 */
const sessionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    tokenHash: { type: String, required: true, unique: true, minlength: 64, maxlength: 64 },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    lastUsedAt: { type: Date, default: null },
    userAgent: { type: String, default: null, maxlength: 512 },
    ip: { type: String, default: null, maxlength: 64 },
  },
  { timestamps: true, versionKey: false },
);

// MongoDB removes the document once `expiresAt` has passed.
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
// Listing a user's active sessions (Phase 2 session management).
sessionSchema.index({ userId: 1, revokedAt: 1, expiresAt: -1 });

export type SessionDocument = InferSchemaType<typeof sessionSchema> & { _id: Types.ObjectId };

export const SessionModel: Model<SessionDocument> =
  (mongoose.models.Session as Model<SessionDocument> | undefined) ??
  mongoose.model<SessionDocument>("Session", sessionSchema);
