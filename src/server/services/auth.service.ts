import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { generateSessionToken, hashSessionToken } from "@/lib/auth/session-token";
import type { LoginInput, RegisterInput } from "@/lib/validators/auth";
import { hashPassword, verifyAgainstDummy, verifyPassword } from "@/server/auth/password";
import { getEnv } from "@/server/config/env";
import { avatarUrl, oid } from "@/server/dto";
import { AppError, conflict } from "@/server/errors";
import { AuthTokenModel, type AuthTokenPurpose } from "@/server/models/auth-token.model";
import { UserModel, type UserDoc } from "@/server/models/user.model";
import { UserSettingsModel } from "@/server/models/user-settings.model";
import { audit } from "@/server/services/audit.service";
import { passwordResetEmail, sendMail, verificationEmail } from "@/server/services/mail.service";
import { getSessionService, type CreatedSession } from "@/server/services/session.service";
import type { MeDTO } from "@/types/chat";

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

const HOUR = 60 * 60 * 1000;

export function toMeDTO(user: UserDoc): MeDTO {
  return {
    id: user._id.toString(),
    name: user.name,
    username: user.username,
    email: user.email,
    emailVerified: !!user.emailVerifiedAt,
    avatarUrl: avatarUrl(user.avatarAttachmentId),
    bio: user.bio,
    phone: user.phone,
    statusMessage: user.statusMessage,
    createdAt: user.createdAt.toISOString(),
  };
}

function isDuplicateKey(error: unknown): error is { keyPattern?: Record<string, unknown> } {
  return typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
}

async function issueToken(userId: Types.ObjectId, purpose: AuthTokenPurpose, ttlMs: number): Promise<string> {
  // Only the newest link of each kind is valid.
  await AuthTokenModel.deleteMany({ userId, purpose, usedAt: null });
  const token = generateSessionToken();
  await AuthTokenModel.create({
    userId,
    purpose,
    tokenHash: hashSessionToken(token, getEnv().SESSION_SECRET),
    expiresAt: new Date(Date.now() + ttlMs),
  });
  return token;
}

async function consumeToken(token: string, purpose: AuthTokenPurpose) {
  const tokenHash = hashSessionToken(token, getEnv().SESSION_SECRET);
  const record = await AuthTokenModel.findOneAndUpdate(
    { tokenHash, purpose, usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
    { returnDocument: "after" },
  ).lean();
  if (!record) throw new AppError("VALIDATION_ERROR", "This link is invalid or has expired");
  return record;
}

async function sendVerification(user: Pick<UserDoc, "_id" | "email" | "name">): Promise<void> {
  const token = await issueToken(user._id, "email_verify", 24 * HOUR);
  const url = `${getEnv().NEXT_PUBLIC_APP_URL}/verify-email?token=${token}`;
  await sendMail(verificationEmail(user.email, user.name, url));
}

async function startSession(userId: string, meta: RequestMeta): Promise<CreatedSession> {
  return getSessionService().createSession({
    userId,
    ttlDays: getEnv().SESSION_TTL_DAYS,
    userAgent: meta.userAgent,
    ip: meta.ip,
  });
}

export const authService = {
  async register(
    input: RegisterInput,
    meta: RequestMeta,
  ): Promise<{ user: MeDTO; session: CreatedSession | null; requiresVerification: boolean }> {
    const existing = await UserModel.findOne({ $or: [{ email: input.email }, { username: input.username }] }, {
      email: 1,
      username: 1,
    }).lean();
    if (existing?.email === input.email) throw conflict("An account with this e-mail already exists");
    if (existing?.username === input.username) throw conflict("This username is taken");

    let user: UserDoc;
    try {
      const created = await UserModel.create({
        name: input.name,
        searchName: input.name.toLowerCase(),
        username: input.username,
        email: input.email,
        passwordHash: await hashPassword(input.password),
      });
      user = created.toObject();
    } catch (error) {
      if (isDuplicateKey(error)) {
        throw conflict(error.keyPattern?.email ? "An account with this e-mail already exists" : "This username is taken");
      }
      throw error;
    }
    await UserSettingsModel.create({ userId: user._id });

    await sendVerification(user);
    await audit({ actorId: user._id.toString(), action: "auth.register", ...meta });

    const requiresVerification = getEnv().REQUIRE_EMAIL_VERIFICATION;
    const session = requiresVerification ? null : await startSession(user._id.toString(), meta);
    return { user: toMeDTO(user), session, requiresVerification };
  },

  async login(input: LoginInput, meta: RequestMeta): Promise<{ user: MeDTO; session: CreatedSession }> {
    const byEmail = input.identifier.includes("@");
    const user = await UserModel.findOne(byEmail ? { email: input.identifier } : { username: input.identifier })
      .select("+passwordHash")
      .lean<UserDoc>();

    if (!user || user.deletedAt) {
      await verifyAgainstDummy(input.password);
      await audit({ action: "auth.login_failed", metadata: { reason: "unknown_account" }, ...meta });
      throw new AppError("UNAUTHORIZED", "Incorrect e-mail/username or password");
    }
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      await audit({ actorId: user._id.toString(), action: "auth.login_failed", metadata: { reason: "password" }, ...meta });
      throw new AppError("UNAUTHORIZED", "Incorrect e-mail/username or password");
    }
    if (getEnv().REQUIRE_EMAIL_VERIFICATION && !user.emailVerifiedAt) {
      throw new AppError("EMAIL_NOT_VERIFIED", "Verify your e-mail address before signing in. We've sent a new link.");
    }
    if (user.deactivatedAt) {
      // Signing in again reactivates a deactivated account.
      await UserModel.updateOne({ _id: user._id }, { $set: { deactivatedAt: null } });
      user.deactivatedAt = null;
      await audit({ actorId: user._id.toString(), action: "account.reactivated", ...meta });
    }

    const session = await startSession(user._id.toString(), meta);
    await audit({ actorId: user._id.toString(), action: "auth.login", targetType: "session", targetId: session.session.id, ...meta });
    return { user: toMeDTO(user), session };
  },

  async resendVerificationForEmail(email: string): Promise<void> {
    const user = await UserModel.findOne({ email, deletedAt: null }).lean<UserDoc>();
    if (user && !user.emailVerifiedAt) await sendVerification(user);
  },

  async resendVerification(userId: string): Promise<void> {
    const user = await UserModel.findById(userId).lean<UserDoc>();
    if (!user) throw new AppError("NOT_FOUND", "Account not found");
    if (user.emailVerifiedAt) throw conflict("Your e-mail is already verified");
    await sendVerification(user);
  },

  async verifyEmail(token: string): Promise<void> {
    const record = await consumeToken(token, "email_verify");
    await UserModel.updateOne({ _id: record.userId, emailVerifiedAt: null }, { $set: { emailVerifiedAt: new Date() } });
    await audit({ actorId: record.userId.toString(), action: "auth.email_verified" });
  },

  /** Always succeeds from the caller's point of view, so it can't be used to discover accounts. */
  async forgotPassword(email: string, meta: RequestMeta): Promise<void> {
    const user = await UserModel.findOne({ email, deletedAt: null }).lean<UserDoc>();
    if (!user) return;
    const token = await issueToken(user._id, "password_reset", HOUR);
    const url = `${getEnv().NEXT_PUBLIC_APP_URL}/reset-password?token=${token}`;
    await sendMail(passwordResetEmail(user.email, user.name, url));
    await audit({ actorId: user._id.toString(), action: "auth.password_reset_requested", ...meta });
  },

  async resetPassword(token: string, password: string, meta: RequestMeta): Promise<void> {
    const record = await consumeToken(token, "password_reset");
    await UserModel.updateOne(
      { _id: record.userId },
      // Following the e-mailed link proves ownership of the address.
      { $set: { passwordHash: await hashPassword(password), emailVerifiedAt: new Date() } },
    );
    await getSessionService().revokeAllForUser(record.userId.toString());
    await audit({ actorId: record.userId.toString(), action: "auth.password_reset", ...meta });
  },

  async changePassword(
    userId: string,
    sessionId: string,
    currentPassword: string,
    newPassword: string,
    meta: RequestMeta,
  ): Promise<void> {
    const user = await UserModel.findById(userId).select("+passwordHash").lean<UserDoc>();
    if (!user || !(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new AppError("VALIDATION_ERROR", "Your current password is incorrect", {
        fieldErrors: { currentPassword: ["Incorrect password"] },
      });
    }
    await UserModel.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(newPassword) } });
    // Every other device must sign in again with the new password.
    await getSessionService().revokeAllForUser(userId, sessionId);
    await audit({ actorId: userId, action: "auth.password_changed", ...meta });
  },

  async assertPassword(userId: string, password: string): Promise<UserDoc> {
    const user = await UserModel.findById(userId).select("+passwordHash").lean<UserDoc>();
    if (!user || !(await verifyPassword(user.passwordHash, password))) {
      throw new AppError("VALIDATION_ERROR", "Incorrect password", { fieldErrors: { password: ["Incorrect password"] } });
    }
    return user;
  },

  async deactivate(userId: string, password: string, meta: RequestMeta): Promise<void> {
    await this.assertPassword(userId, password);
    await UserModel.updateOne({ _id: oid(userId) }, { $set: { deactivatedAt: new Date() } });
    await getSessionService().revokeAllForUser(userId);
    await audit({ actorId: userId, action: "account.deactivated", ...meta });
  },

  /**
   * Deletes an account. Personal data is erased; messages already sent stay
   * in conversations attributed to "Deleted account" so others' history
   * remains coherent.
   */
  async deleteAccount(userId: string, password: string, meta: RequestMeta): Promise<void> {
    await this.assertPassword(userId, password);
    const { groupService } = await import("@/server/services/group.service");
    const { userService } = await import("@/server/services/user.service");

    await groupService.leaveAllGroups(userId);
    await userService.eraseSocialData(userId);
    await UserModel.updateOne(
      { _id: oid(userId) },
      {
        $set: {
          name: "Deleted account",
          searchName: "deleted account",
          username: `deleted_${userId}`,
          email: `deleted+${userId}@invalid.local`,
          passwordHash: randomBytes(32).toString("hex"),
          avatarAttachmentId: null,
          bio: "",
          phone: null,
          statusMessage: "",
          deletedAt: new Date(),
        },
      },
    );
    await getSessionService().revokeAllForUser(userId);
    await audit({ actorId: userId, action: "account.deleted", ...meta });
  },
};
