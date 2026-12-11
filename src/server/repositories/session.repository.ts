import { Types } from "mongoose";
import { SessionModel } from "@/server/models/session.model";

export interface ActiveSessionRecord {
  id: string;
  userId: string;
  expiresAt: Date;
}

export interface CreateSessionRecord {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  userAgent?: string | null;
  ip?: string | null;
}

export const sessionRepository = {
  async create(input: CreateSessionRecord): Promise<ActiveSessionRecord> {
    const doc = await SessionModel.create({
      userId: new Types.ObjectId(input.userId),
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      userAgent: input.userAgent?.slice(0, 512) ?? null,
      ip: input.ip?.slice(0, 64) ?? null,
    });
    return { id: doc._id.toString(), userId: input.userId, expiresAt: doc.expiresAt };
  },

  /** Finds a session that is neither revoked nor expired. */
  async findActiveByTokenHash(tokenHash: string, now = new Date()): Promise<ActiveSessionRecord | null> {
    const doc = await SessionModel.findOne(
      { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
      { userId: 1, expiresAt: 1 },
    ).lean();
    if (!doc) return null;
    return { id: doc._id.toString(), userId: doc.userId.toString(), expiresAt: doc.expiresAt };
  },

  async touch(sessionId: string, now = new Date()): Promise<void> {
    await SessionModel.updateOne({ _id: sessionId }, { $set: { lastUsedAt: now } });
  },

  /** Marks a session revoked. Returns false when it was already revoked or missing. */
  async revoke(sessionId: string, now = new Date()): Promise<boolean> {
    const result = await SessionModel.updateOne(
      { _id: sessionId, revokedAt: null },
      { $set: { revokedAt: now } },
    );
    return result.modifiedCount === 1;
  },
};
