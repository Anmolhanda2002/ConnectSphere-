import { Types } from "mongoose";
import type { ProfileInput, SettingsInput } from "@/lib/validators/auth";
import { loadUserSummaries, oid, SUMMARY_FIELDS, toUserSummary } from "@/server/dto";
import { AppError, conflict, notFound } from "@/server/errors";
import { AttachmentModel } from "@/server/models/attachment.model";
import { NotificationModel } from "@/server/models/notification.model";
import { BlockedUserModel, ContactModel, StarredMessageModel } from "@/server/models/social.model";
import { UserModel, type UserDoc } from "@/server/models/user.model";
import { UserSettingsModel, type UserSettingsDoc } from "@/server/models/user-settings.model";
import { emitToUser } from "@/server/realtime/emitter";
import { audit } from "@/server/services/audit.service";
import { toMeDTO, type RequestMeta } from "@/server/services/auth.service";
import type { MeDTO, UserProfile, UserSettingsDTO, UserSummary } from "@/types/chat";

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function toSettingsDTO(s: UserSettingsDoc): UserSettingsDTO {
  return { appearance: s.appearance, privacy: s.privacy, notifications: s.notifications };
}

export const userService = {
  async getMe(userId: string): Promise<MeDTO> {
    const user = await UserModel.findById(userId).lean<UserDoc>();
    if (!user || user.deletedAt) throw new AppError("UNAUTHORIZED", "Account not found");
    return toMeDTO(user);
  },

  async updateProfile(userId: string, input: ProfileInput): Promise<MeDTO> {
    const update: Record<string, unknown> = {};
    if (input.name !== undefined) {
      update.name = input.name;
      update.searchName = input.name.toLowerCase();
    }
    if (input.bio !== undefined) update.bio = input.bio;
    if (input.statusMessage !== undefined) update.statusMessage = input.statusMessage;
    if (input.phone !== undefined) update.phone = input.phone || null;
    if (input.username !== undefined) {
      const taken = await UserModel.exists({ username: input.username, _id: { $ne: oid(userId) } });
      if (taken) throw new AppError("CONFLICT", "This username is taken", { fieldErrors: { username: ["Taken"] } });
      update.username = input.username;
    }
    if (input.avatarAttachmentId !== undefined) {
      if (input.avatarAttachmentId === null) {
        update.avatarAttachmentId = null;
      } else {
        const attachment = await AttachmentModel.findOne({
          _id: oid(input.avatarAttachmentId),
          ownerId: oid(userId),
          purpose: "avatar",
          status: "ready",
        }).lean();
        if (!attachment) throw new AppError("VALIDATION_ERROR", "Upload the avatar image first");
        update.avatarAttachmentId = attachment._id;
      }
    }
    try {
      const user = await UserModel.findByIdAndUpdate(userId, { $set: update }, { returnDocument: "after", runValidators: true }).lean<UserDoc>();
      if (!user) throw notFound("Account");
      return toMeDTO(user);
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw conflict("This username is taken");
      throw error;
    }
  },

  async getSettings(userId: string): Promise<UserSettingsDTO> {
    const settings = await UserSettingsModel.findOneAndUpdate(
      { userId: oid(userId) },
      { $setOnInsert: { userId: oid(userId) } },
      { upsert: true, returnDocument: "after" },
    ).lean<UserSettingsDoc>();
    return toSettingsDTO(settings!);
  },

  async updateSettings(userId: string, input: SettingsInput): Promise<UserSettingsDTO> {
    const set: Record<string, unknown> = {};
    for (const section of ["appearance", "privacy", "notifications"] as const) {
      for (const [key, value] of Object.entries(input[section] ?? {})) {
        if (value !== undefined) set[`${section}.${key}`] = value;
      }
    }
    const settings = await UserSettingsModel.findOneAndUpdate(
      { userId: oid(userId) },
      { $set: set },
      { upsert: true, returnDocument: "after", runValidators: true },
    ).lean<UserSettingsDoc>();
    if (input.privacy) {
      const { presenceService } = await import("@/server/realtime/presence");
      await presenceService.invalidateViewers(userId);
    }
    return toSettingsDTO(settings!);
  },

  async getSettingsMap(userIds: string[]): Promise<Map<string, UserSettingsDoc>> {
    const docs = await UserSettingsModel.find({ userId: { $in: userIds.map(oid) } }).lean<UserSettingsDoc[]>();
    return new Map(docs.map((d) => [d.userId.toString(), d]));
  },

  async getProfile(viewerId: string, targetId: string): Promise<UserProfile> {
    if (!Types.ObjectId.isValid(targetId)) throw notFound("User");
    const user = await UserModel.findById(targetId).lean<UserDoc>();
    if (!user) throw notFound("User");
    const [isContact, isBlocked] = await Promise.all([
      ContactModel.exists({ ownerId: oid(viewerId), contactId: user._id }),
      BlockedUserModel.exists({ blockerId: oid(viewerId), blockedId: user._id }),
    ]);
    return {
      ...toUserSummary(user),
      bio: user.deletedAt ? "" : user.bio,
      statusMessage: user.deletedAt ? "" : user.statusMessage,
      isContact: !!isContact,
      isBlocked: !!isBlocked,
      createdAt: user.createdAt.toISOString(),
    };
  },

  /** Prefix search on username and name. Excludes deleted/deactivated users and users who blocked the viewer. */
  async search(viewerId: string, query: string, limit = 20): Promise<UserSummary[]> {
    const q = query.trim().toLowerCase().replace(/^@/, "");
    if (q.length < 2) return [];
    const blockedMe = await BlockedUserModel.find({ blockedId: oid(viewerId) }, { blockerId: 1 }).lean();
    const regex = new RegExp(`^${escapeRegex(q)}`);
    const users = await UserModel.find(
      {
        _id: { $nin: [oid(viewerId), ...blockedMe.map((b) => b.blockerId)] },
        deletedAt: null,
        deactivatedAt: null,
        $or: [{ username: regex }, { searchName: regex }, { searchName: new RegExp(` ${escapeRegex(q)}`) }],
      },
      SUMMARY_FIELDS,
    )
      .limit(Math.min(limit, 50))
      .lean<UserDoc[]>();
    return users.map(toUserSummary);
  },

  async isBlockedEitherWay(a: string, b: string): Promise<boolean> {
    return !!(await BlockedUserModel.exists({
      $or: [
        { blockerId: oid(a), blockedId: oid(b) },
        { blockerId: oid(b), blockedId: oid(a) },
      ],
    }));
  },

  async isContact(ownerId: string, contactId: string): Promise<boolean> {
    return !!(await ContactModel.exists({ ownerId: oid(ownerId), contactId: oid(contactId) }));
  },

  async listContacts(userId: string): Promise<UserSummary[]> {
    const contacts = await ContactModel.find({ ownerId: oid(userId) }).sort({ createdAt: -1 }).lean();
    const summaries = await loadUserSummaries(contacts.map((c) => c.contactId.toString()));
    return contacts
      .map((c) => summaries.get(c.contactId.toString())!)
      .filter((u) => !u.deleted)
      .sort((a, b) => a.name.localeCompare(b.name));
  },

  async addContact(userId: string, contactId: string): Promise<void> {
    if (userId === contactId) throw new AppError("VALIDATION_ERROR", "You can't add yourself");
    const target = await UserModel.exists({ _id: oid(contactId), deletedAt: null });
    if (!target) throw notFound("User");
    await ContactModel.updateOne(
      { ownerId: oid(userId), contactId: oid(contactId) },
      { $setOnInsert: { ownerId: oid(userId), contactId: oid(contactId) } },
      { upsert: true },
    );
    const { presenceService } = await import("@/server/realtime/presence");
    await presenceService.invalidateViewers(userId);
  },

  async removeContact(userId: string, contactId: string): Promise<void> {
    await ContactModel.deleteOne({ ownerId: oid(userId), contactId: oid(contactId) });
    const { presenceService } = await import("@/server/realtime/presence");
    await presenceService.invalidateViewers(userId);
  },

  async listBlocked(userId: string): Promise<UserSummary[]> {
    const blocks = await BlockedUserModel.find({ blockerId: oid(userId) }).sort({ createdAt: -1 }).lean();
    const summaries = await loadUserSummaries(blocks.map((b) => b.blockedId.toString()));
    return blocks.map((b) => summaries.get(b.blockedId.toString())!);
  },

  async block(userId: string, targetId: string, meta: RequestMeta): Promise<void> {
    if (userId === targetId) throw new AppError("VALIDATION_ERROR", "You can't block yourself");
    if (!(await UserModel.exists({ _id: oid(targetId) }))) throw notFound("User");
    await BlockedUserModel.updateOne(
      { blockerId: oid(userId), blockedId: oid(targetId) },
      { $setOnInsert: { blockerId: oid(userId), blockedId: oid(targetId) } },
      { upsert: true },
    );
    await ContactModel.deleteOne({ ownerId: oid(userId), contactId: oid(targetId) });
    const { presenceService } = await import("@/server/realtime/presence");
    await Promise.all([presenceService.invalidateViewers(userId), presenceService.invalidateViewers(targetId)]);
    await this.notifyPrivateConversationChanged(userId, targetId);
    await audit({ actorId: userId, action: "user.blocked", targetType: "user", targetId, ...meta });
  },

  async unblock(userId: string, targetId: string, meta: RequestMeta): Promise<void> {
    await BlockedUserModel.deleteOne({ blockerId: oid(userId), blockedId: oid(targetId) });
    const { presenceService } = await import("@/server/realtime/presence");
    await Promise.all([presenceService.invalidateViewers(userId), presenceService.invalidateViewers(targetId)]);
    await this.notifyPrivateConversationChanged(userId, targetId);
    await audit({ actorId: userId, action: "user.unblocked", targetType: "user", targetId, ...meta });
  },

  async notifyPrivateConversationChanged(a: string, b: string): Promise<void> {
    const { ConversationModel } = await import("@/server/models/conversation.model");
    const key = [a, b].sort().join(":");
    const conversation = await ConversationModel.findOne({ privateKey: key }, { _id: 1 }).lean();
    if (!conversation) return;
    const payload = { conversationId: conversation._id.toString() };
    emitToUser(a, "conversation_updated", payload);
    emitToUser(b, "conversation_updated", payload);
  },

  async report(
    reporterId: string,
    input: { userId: string; reason: string; messageId?: string },
    meta: RequestMeta,
  ): Promise<void> {
    if (!(await UserModel.exists({ _id: oid(input.userId) }))) throw notFound("User");
    await audit({
      actorId: reporterId,
      action: "user.reported",
      targetType: "user",
      targetId: input.userId,
      metadata: { reason: input.reason, messageId: input.messageId ?? null },
      ...meta,
    });
  },

  /** Removes a deleted account's personal relationships and preferences. */
  async eraseSocialData(userId: string): Promise<void> {
    const id = oid(userId);
    await Promise.all([
      ContactModel.deleteMany({ $or: [{ ownerId: id }, { contactId: id }] }),
      BlockedUserModel.deleteMany({ $or: [{ blockerId: id }, { blockedId: id }] }),
      StarredMessageModel.deleteMany({ userId: id }),
      NotificationModel.deleteMany({ recipientId: id }),
      UserSettingsModel.deleteOne({ userId: id }),
    ]);
  },
};
