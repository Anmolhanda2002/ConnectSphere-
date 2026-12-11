import { Types } from "mongoose";
import { generateSessionToken, hashSessionToken, isWellFormedSessionToken } from "@/lib/auth/session-token";
import { getEnv } from "@/server/config/env";
import { SessionModel } from "@/server/models/session.model";
import { sessionRepository, type ActiveSessionRecord } from "@/server/repositories/session.repository";
import { disconnectSessionSockets } from "@/server/socket/socket-registry";
import type { SessionDTO } from "@/types/chat";

const DAY_MS = 24 * 60 * 60 * 1000;

export interface CreateSessionInput {
  userId: string;
  ttlDays: number;
  userAgent?: string | null;
  ip?: string | null;
}

export interface CreatedSession {
  /** Raw token for the cookie. Never persist or log it. */
  token: string;
  session: ActiveSessionRecord;
}

/**
 * Session lifecycle. Login/registration call `createSession`; the Socket.IO
 * handshake and protected API routes call `resolveSession`.
 */
export function createSessionService(secret: string) {
  return {
    async createSession(input: CreateSessionInput): Promise<CreatedSession> {
      const token = generateSessionToken();
      const session = await sessionRepository.create({
        userId: input.userId,
        tokenHash: hashSessionToken(token, secret),
        expiresAt: new Date(Date.now() + input.ttlDays * DAY_MS),
        userAgent: input.userAgent,
        ip: input.ip,
      });
      return { token, session };
    },

    /** Returns the active session for a raw token, or null if invalid, expired or revoked. */
    async resolveSession(token: string): Promise<ActiveSessionRecord | null> {
      if (!isWellFormedSessionToken(token)) return null;
      return sessionRepository.findActiveByTokenHash(hashSessionToken(token, secret));
    },

    /**
     * Revokes a session and disconnects every socket using it, on every
     * instance (the broadcast goes through the Socket.IO Redis adapter).
     */
    async revokeSession(sessionId: string): Promise<boolean> {
      const revoked = await sessionRepository.revoke(sessionId);
      disconnectSessionSockets(sessionId, "revoked");
      return revoked;
    },

    /** Revokes every active session of a user, optionally keeping one. */
    async revokeAllForUser(userId: string, exceptSessionId?: string): Promise<number> {
      const filter: Record<string, unknown> = { userId: new Types.ObjectId(userId), revokedAt: null };
      if (exceptSessionId) filter._id = { $ne: new Types.ObjectId(exceptSessionId) };
      const sessions = await SessionModel.find(filter, { _id: 1 }).lean();
      if (sessions.length === 0) return 0;
      await SessionModel.updateMany({ _id: { $in: sessions.map((s) => s._id) } }, { $set: { revokedAt: new Date() } });
      for (const s of sessions) disconnectSessionSockets(s._id.toString(), "revoked");
      return sessions.length;
    },

    async listForUser(userId: string, currentSessionId: string): Promise<SessionDTO[]> {
      const sessions = await SessionModel.find({
        userId: new Types.ObjectId(userId),
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      })
        .sort({ lastUsedAt: -1, createdAt: -1 })
        .lean();
      return sessions.map((s) => ({
        id: s._id.toString(),
        current: s._id.toString() === currentSessionId,
        userAgent: s.userAgent ?? null,
        ip: s.ip ?? null,
        createdAt: (s as unknown as { createdAt: Date }).createdAt.toISOString(),
        lastUsedAt: s.lastUsedAt ? s.lastUsedAt.toISOString() : null,
        expiresAt: s.expiresAt.toISOString(),
      }));
    },
  };
}

export type SessionService = ReturnType<typeof createSessionService>;

let cached: { secret: string; service: SessionService } | null = null;

/** Session service bound to the configured SESSION_SECRET. */
export function getSessionService(): SessionService {
  const secret = getEnv().SESSION_SECRET;
  if (!cached || cached.secret !== secret) cached = { secret, service: createSessionService(secret) };
  return cached.service;
}
