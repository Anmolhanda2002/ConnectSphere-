import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { runInTransaction } from "@/lib/database/mongoose";
import { getEnv } from "@/server/config/env";
import { avatarUrl, loadUserSummaries, oid } from "@/server/dto";
import { AppError, badRequest, forbidden, notFound } from "@/server/errors";
import { AttachmentModel } from "@/server/models/attachment.model";
import { ConversationMemberModel, type ConversationMemberDoc } from "@/server/models/conversation-member.model";
import { ConversationModel, type ConversationDoc } from "@/server/models/conversation.model";
import { GroupModel, type GroupDoc, type GroupSettings } from "@/server/models/group.model";
import { type MessageDoc } from "@/server/models/message.model";
import { BlockedUserModel } from "@/server/models/social.model";
import { UserModel } from "@/server/models/user.model";
import { emitToUser, emitToUsers } from "@/server/realtime/emitter";
import { audit } from "@/server/services/audit.service";
import { conversationService } from "@/server/services/conversation.service";
import { messageService } from "@/server/services/message.service";
import { notificationService } from "@/server/services/notification.service";
import type { ConversationDTO } from "@/types/chat";

const isAdminRole = (m: Pick<ConversationMemberDoc, "role">) => m.role === "owner" || m.role === "admin";

interface GroupContext {
  conversation: ConversationDoc;
  member: ConversationMemberDoc;
  group: GroupDoc;
}

async function loadGroup(conversationId: string, userId: string): Promise<GroupContext> {
  const { conversation, member } = await conversationService.requireActiveMember(conversationId, userId);
  if (conversation.type !== "group" || !conversation.groupId) throw badRequest("This is not a group");
  const group = await GroupModel.findById(conversation.groupId).lean<GroupDoc>();
  if (!group) throw notFound("Group");
  return { conversation, member, group };
}

function requirePolicy(policy: "all" | "admins", member: ConversationMemberDoc, message: string) {
  if (policy === "admins" && !isAdminRole(member)) throw forbidden(message);
}

async function validateAvatar(userId: string, attachmentId: string): Promise<Types.ObjectId> {
  const attachment = await AttachmentModel.findOne({
    _id: oid(attachmentId),
    ownerId: oid(userId),
    purpose: "group_avatar",
    status: "ready",
  }).lean();
  if (!attachment) throw badRequest("Upload the group photo first");
  return attachment._id;
}

/** Users that exist, aren't deleted/deactivated, and haven't blocked the actor. */
async function eligibleUsers(actorId: string, userIds: string[]): Promise<string[]> {
  const ids = Array.from(new Set(userIds)).filter((id) => id !== actorId && Types.ObjectId.isValid(id));
  if (ids.length === 0) return [];
  const [users, blocks] = await Promise.all([
    UserModel.find({ _id: { $in: ids.map(oid) }, deletedAt: null, deactivatedAt: null }, { _id: 1 }).lean(),
    BlockedUserModel.find({ blockerId: { $in: ids.map(oid) }, blockedId: oid(actorId) }, { blockerId: 1 }).lean(),
  ]);
  const blockedActor = new Set(blocks.map((b) => b.blockerId.toString()));
  return users.map((u) => u._id.toString()).filter((id) => !blockedActor.has(id));
}

async function refreshMemberCount(groupId: Types.ObjectId, conversationId: Types.ObjectId): Promise<void> {
  const count = await ConversationMemberModel.countDocuments({ conversationId, status: "active" });
  await GroupModel.updateOne({ _id: groupId }, { $set: { memberCount: count } });
}

async function broadcastSystem(messages: MessageDoc[]): Promise<void> {
  for (const m of messages) await messageService.broadcastNew(m);
}

/** Sends each new member their own view of the conversation. */
async function announceConversation(conversation: ConversationDoc, userIds: string[]): Promise<void> {
  for (const id of userIds) {
    const [dto] = await conversationService.toDTOs(id, [conversation]);
    if (dto) emitToUser(id, "conversation_created", { conversation: dto });
  }
}

export const groupService = {
  async create(
    userId: string,
    input: { name: string; description?: string; memberIds: string[]; avatarAttachmentId?: string },
  ): Promise<ConversationDTO> {
    const name = input.name.trim();
    if (!name) throw badRequest("Give the group a name");
    const members = await eligibleUsers(userId, input.memberIds);
    if (members.length === 0) throw badRequest("Add at least one member");
    if (members.length + 1 > getEnv().MAX_GROUP_MEMBERS) throw badRequest(`Groups can have up to ${getEnv().MAX_GROUP_MEMBERS} members`);
    const avatar = input.avatarAttachmentId ? await validateAvatar(userId, input.avatarAttachmentId) : null;

    const systemMessages: MessageDoc[] = [];
    const conversationId = new Types.ObjectId();
    const groupId = new Types.ObjectId();
    await runInTransaction(async (session) => {
      systemMessages.length = 0;
      await ConversationModel.create(
        [{ _id: conversationId, type: "group", groupId, createdBy: oid(userId), participantIds: [], privateKey: null }],
        { session },
      );
      await GroupModel.create(
        [
          {
            _id: groupId,
            conversationId,
            name,
            description: input.description?.trim() ?? "",
            avatarAttachmentId: avatar,
            ownerId: oid(userId),
            memberCount: members.length + 1,
          },
        ],
        { session },
      );
      await ConversationMemberModel.create(
        [
          { conversationId, userId: oid(userId), type: "group" as const, role: "owner" as const },
          ...members.map((id) => ({
            conversationId,
            userId: oid(id),
            type: "group" as const,
            role: "member" as const,
            addedBy: oid(userId),
          })),
        ],
        { session, ordered: true },
      );
      systemMessages.push(await messageService.system(conversationId, "group_created", userId, [], name, session));
      systemMessages.push(await messageService.system(conversationId, "member_added", userId, members, "", session));
    });

    const conversation = (await ConversationModel.findById(conversationId).lean<ConversationDoc>())!;
    await broadcastSystem(systemMessages);
    await announceConversation(conversation, [userId, ...members]);
    await notificationService.create(members, {
      type: "group_invitation",
      actorId: userId,
      conversationId: conversationId.toString(),
      text: `You were added to "${name}"`,
    });
    await audit({ actorId: userId, action: "group.created", targetType: "conversation", targetId: conversationId.toString() });
    return (await conversationService.toDTOs(userId, [conversation]))[0]!;
  },

  async update(
    userId: string,
    input: { conversationId: string; name?: string; description?: string; avatarAttachmentId?: string | null; settings?: Partial<GroupSettings> },
  ): Promise<void> {
    const { conversation, member, group } = await loadGroup(input.conversationId, userId);
    const set: Record<string, unknown> = {};
    const events: Array<{ event: "group_renamed" | "group_description_changed" | "group_avatar_changed" | "group_settings_changed"; value: string }> = [];

    if (input.name !== undefined || input.description !== undefined || input.avatarAttachmentId !== undefined) {
      requirePolicy(group.settings.editInfoPolicy, member, "Only admins can edit group info");
    }
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) throw badRequest("Give the group a name");
      if (name !== group.name) {
        set.name = name;
        events.push({ event: "group_renamed", value: name });
      }
    }
    if (input.description !== undefined && input.description.trim() !== group.description) {
      set.description = input.description.trim();
      events.push({ event: "group_description_changed", value: "" });
    }
    if (input.avatarAttachmentId !== undefined) {
      set.avatarAttachmentId = input.avatarAttachmentId ? await validateAvatar(userId, input.avatarAttachmentId) : null;
      events.push({ event: "group_avatar_changed", value: "" });
    }
    if (input.settings && Object.keys(input.settings).length) {
      if (!isAdminRole(member)) throw forbidden("Only admins can change group settings");
      for (const [key, value] of Object.entries(input.settings)) {
        if (value === "all" || value === "admins") set[`settings.${key}`] = value;
      }
      events.push({ event: "group_settings_changed", value: "" });
    }
    if (Object.keys(set).length === 0) return;

    await GroupModel.updateOne({ _id: group._id }, { $set: set }, { runValidators: true });
    for (const e of events) await messageService.system(conversation._id, e.event, userId, [], e.value);
    const conversationId = conversation._id.toString();
    emitToUsers(await conversationService.getActiveMemberIds(conversationId), "group_updated", { conversationId });
  },

  async addMembers(userId: string, conversationId: string, userIds: string[]): Promise<string[]> {
    const { conversation, member, group } = await loadGroup(conversationId, userId);
    requirePolicy(group.settings.addMembersPolicy, member, "Only admins can add members");
    const candidates = await eligibleUsers(userId, userIds);
    const existing = await ConversationMemberModel.find(
      { conversationId: conversation._id, userId: { $in: candidates.map(oid) }, status: "active" },
      { userId: 1 },
    ).lean();
    const already = new Set(existing.map((e) => e.userId.toString()));
    const toAdd = candidates.filter((id) => !already.has(id));
    if (toAdd.length === 0) return [];
    if (group.memberCount + toAdd.length > getEnv().MAX_GROUP_MEMBERS) {
      throw badRequest(`Groups can have up to ${getEnv().MAX_GROUP_MEMBERS} members`);
    }

    const current = await ConversationModel.findById(conversation._id, { lastSeq: 1 }).lean();
    const historyFromSeq = current?.lastSeq ?? conversation.lastSeq;
    await this.activateMembers(conversation._id, toAdd, historyFromSeq, userId);
    await refreshMemberCount(group._id, conversation._id);
    await conversationService.invalidateMembers(conversationId);

    await messageService.system(conversation._id, "member_added", userId, toAdd);
    const users = await loadUserSummaries(toAdd);
    emitToUsers(await conversationService.getActiveMemberIds(conversationId), "group_member_added", {
      conversationId,
      users: toAdd.map((id) => users.get(id)!),
      by: userId,
    });
    const fresh = (await ConversationModel.findById(conversation._id).lean<ConversationDoc>())!;
    await announceConversation(fresh, toAdd);
    await notificationService.create(toAdd, {
      type: "group_member_added",
      actorId: userId,
      conversationId,
      text: `You were added to "${group.name}"`,
    });
    await audit({ actorId: userId, action: "group.members_added", targetType: "conversation", targetId: conversationId, metadata: { userIds: toAdd } });
    return toAdd;
  },

  /** Creates or re-activates memberships. New members only see messages from now on. */
  async activateMembers(conversationId: Types.ObjectId, userIds: string[], historyFromSeq: number, addedBy: string | null) {
    await ConversationMemberModel.bulkWrite(
      userIds.map((id) => ({
        updateOne: {
          filter: { conversationId, userId: oid(id) },
          update: {
            $set: {
              status: "active",
              role: "member",
              joinedAt: new Date(),
              historyFromSeq,
              leftAtSeq: null,
              lastReadSeq: historyFromSeq,
              lastDeliveredSeq: historyFromSeq,
              addedBy: addedBy ? oid(addedBy) : null,
            },
            $setOnInsert: { type: "group" },
          },
          upsert: true,
        },
      })),
    );
  },

  async removeMember(userId: string, conversationId: string, targetId: string): Promise<void> {
    if (userId === targetId) return this.leave(userId, conversationId);
    const { conversation, member, group } = await loadGroup(conversationId, userId);
    if (!isAdminRole(member)) throw forbidden("Only admins can remove members");
    const target = await ConversationMemberModel.findOne({ conversationId: conversation._id, userId: oid(targetId), status: "active" }).lean<ConversationMemberDoc>();
    if (!target) throw notFound("Member");
    if (target.role === "owner") throw forbidden("The owner can't be removed");
    if (target.role === "admin" && member.role !== "owner") throw forbidden("Only the owner can remove an admin");

    // The removed member still sees the message announcing their removal.
    const system = await messageService.system(conversation._id, "member_removed", userId, [targetId]);
    await ConversationMemberModel.updateOne({ _id: target._id }, { $set: { status: "removed", leftAtSeq: system.seq } });
    await refreshMemberCount(group._id, conversation._id);
    await conversationService.invalidateMembers(conversationId);
    emitToUsers([...(await conversationService.getActiveMemberIds(conversationId)), targetId], "group_member_removed", {
      conversationId,
      userId: targetId,
      by: userId,
    });
    await audit({ actorId: userId, action: "group.member_removed", targetType: "user", targetId, metadata: { conversationId } });
  },

  async leave(userId: string, conversationId: string): Promise<void> {
    const { conversation, member, group } = await loadGroup(conversationId, userId);
    if (member.role === "owner") {
      const successor = await ConversationMemberModel.findOne({
        conversationId: conversation._id,
        status: "active",
        userId: { $ne: oid(userId) },
      })
        .sort({ role: 1, joinedAt: 1 }) // "admin" sorts before "member"
        .lean<ConversationMemberDoc>();
      if (successor) {
        await ConversationMemberModel.updateOne({ _id: successor._id }, { $set: { role: "owner" } });
        await GroupModel.updateOne({ _id: group._id }, { $set: { ownerId: successor.userId } });
        await messageService.system(conversation._id, "ownership_transferred", userId, [successor.userId.toString()]);
        emitToUsers(await conversationService.getActiveMemberIds(conversationId), "group_role_updated", {
          conversationId,
          userId: successor.userId.toString(),
          role: "owner",
        });
      }
    }
    const system = await messageService.system(conversation._id, "member_left", userId);
    await ConversationMemberModel.updateOne({ _id: member._id }, { $set: { status: "left", leftAtSeq: system.seq, role: "member" } });
    await refreshMemberCount(group._id, conversation._id);
    await conversationService.invalidateMembers(conversationId);
    emitToUsers([...(await conversationService.getActiveMemberIds(conversationId)), userId], "group_member_left", {
      conversationId,
      userId,
    });
  },

  async setRole(userId: string, conversationId: string, targetId: string, role: "admin" | "member"): Promise<void> {
    const { conversation, member } = await loadGroup(conversationId, userId);
    if (!isAdminRole(member)) throw forbidden("Only admins can change roles");
    const target = await ConversationMemberModel.findOne({ conversationId: conversation._id, userId: oid(targetId), status: "active" }).lean<ConversationMemberDoc>();
    if (!target) throw notFound("Member");
    if (target.role === "owner") throw forbidden("Use ownership transfer to change the owner");
    if (role === "member" && target.role === "admin" && member.role !== "owner" && targetId !== userId) {
      throw forbidden("Only the owner can remove another admin");
    }
    if (target.role === role) return;
    await ConversationMemberModel.updateOne({ _id: target._id }, { $set: { role } });
    await messageService.system(conversation._id, "role_changed", userId, [targetId], role);
    emitToUsers(await conversationService.getActiveMemberIds(conversationId), "group_role_updated", { conversationId, userId: targetId, role });
    await audit({ actorId: userId, action: "group.role_changed", targetType: "user", targetId, metadata: { conversationId, role } });
  },

  async transferOwnership(userId: string, conversationId: string, targetId: string): Promise<void> {
    const { conversation, member, group } = await loadGroup(conversationId, userId);
    if (member.role !== "owner") throw forbidden("Only the owner can transfer ownership");
    if (targetId === userId) return;
    const target = await ConversationMemberModel.findOne({ conversationId: conversation._id, userId: oid(targetId), status: "active" }).lean();
    if (!target) throw notFound("Member");
    await runInTransaction(async (session) => {
      await ConversationMemberModel.updateOne({ _id: target._id }, { $set: { role: "owner" } }, { session });
      await ConversationMemberModel.updateOne({ _id: member._id }, { $set: { role: "admin" } }, { session });
      await GroupModel.updateOne({ _id: group._id }, { $set: { ownerId: oid(targetId) } }, { session });
    });
    await messageService.system(conversation._id, "ownership_transferred", userId, [targetId]);
    const members = await conversationService.getActiveMemberIds(conversationId);
    emitToUsers(members, "group_role_updated", { conversationId, userId: targetId, role: "owner" });
    emitToUsers(members, "group_role_updated", { conversationId, userId, role: "admin" });
    await audit({ actorId: userId, action: "group.ownership_transferred", targetType: "user", targetId, metadata: { conversationId } });
  },

  async inviteLink(userId: string, conversationId: string, action: "create" | "revoke"): Promise<string | null> {
    const { member, group } = await loadGroup(conversationId, userId);
    requirePolicy(group.settings.addMembersPolicy, member, "Only admins can manage invite links");
    const inviteCode = action === "create" ? randomBytes(9).toString("base64url") : null;
    await GroupModel.updateOne({ _id: group._id }, { $set: { inviteCode } });
    emitToUsers(await conversationService.getActiveMemberIds(conversationId), "group_updated", { conversationId });
    return inviteCode;
  },

  async preview(inviteCode: string): Promise<{ name: string; description: string; avatarUrl: string | null; memberCount: number }> {
    const group = await GroupModel.findOne({ inviteCode }).lean<GroupDoc>();
    if (!group || !inviteCode) throw notFound("Invite link");
    return { name: group.name, description: group.description, avatarUrl: avatarUrl(group.avatarAttachmentId), memberCount: group.memberCount };
  },

  async join(userId: string, inviteCode: string): Promise<ConversationDTO> {
    const group = await GroupModel.findOne({ inviteCode }).lean<GroupDoc>();
    if (!group || !inviteCode) throw notFound("Invite link");
    const conversationId = group.conversationId.toString();
    const existing = await ConversationMemberModel.findOne({ conversationId: group.conversationId, userId: oid(userId) }).lean();
    if (existing?.status === "active") return conversationService.getDTO(userId, conversationId);
    if (group.memberCount + 1 > getEnv().MAX_GROUP_MEMBERS) throw new AppError("FORBIDDEN", "This group is full");

    const conversation = (await ConversationModel.findById(group.conversationId).lean<ConversationDoc>())!;
    await this.activateMembers(group.conversationId, [userId], conversation.lastSeq, null);
    await refreshMemberCount(group._id, group.conversationId);
    await conversationService.invalidateMembers(conversationId);
    await messageService.system(group.conversationId, "member_joined", userId);
    const users = await loadUserSummaries([userId]);
    emitToUsers(await conversationService.getActiveMemberIds(conversationId), "group_member_added", {
      conversationId,
      users: [users.get(userId)!],
      by: userId,
    });
    const fresh = (await ConversationModel.findById(group.conversationId).lean<ConversationDoc>())!;
    await announceConversation(fresh, [userId]);
    return (await conversationService.toDTOs(userId, [fresh]))[0]!;
  },

  /** Account deletion: leave every group (transferring ownership where needed). */
  async leaveAllGroups(userId: string): Promise<void> {
    const memberships = await ConversationMemberModel.find({ userId: oid(userId), type: "group", status: "active" }, { conversationId: 1 }).lean();
    for (const m of memberships) {
      try {
        await this.leave(userId, m.conversationId.toString());
      } catch {
        // Keep going; one broken group must not block account deletion.
      }
    }
  },
};
