import { z } from "zod";
import { groupService } from "@/server/services/group.service";
import { defineHandler } from "./define-handler";
import { id } from "./schemas";

const policy = z.enum(["all", "admins"]);

export const groupCreateHandler = defineHandler({
  event: "group_create",
  schema: z
    .object({
      name: z.string().trim().min(1).max(80),
      description: z.string().max(500).optional(),
      memberIds: z.array(id).min(1).max(255),
      avatarAttachmentId: id.optional(),
    })
    .strict(),
  handle: async (payload, ctx) => ({ conversation: await groupService.create(ctx.userId, payload) }),
});

export const groupUpdateHandler = defineHandler({
  event: "group_update",
  schema: z
    .object({
      conversationId: id,
      name: z.string().trim().min(1).max(80).optional(),
      description: z.string().max(500).optional(),
      avatarAttachmentId: id.nullable().optional(),
      settings: z
        .object({ sendPolicy: policy.optional(), editInfoPolicy: policy.optional(), addMembersPolicy: policy.optional() })
        .strict()
        .optional(),
    })
    .strict(),
  handle: async (payload, ctx) => {
    await groupService.update(ctx.userId, payload);
    return {};
  },
});

export const groupAddMembersHandler = defineHandler({
  event: "group_add_members",
  schema: z.object({ conversationId: id, userIds: z.array(id).min(1).max(100) }).strict(),
  handle: async (payload, ctx) => ({ added: await groupService.addMembers(ctx.userId, payload.conversationId, payload.userIds) }),
});

export const groupRemoveMemberHandler = defineHandler({
  event: "group_remove_member",
  schema: z.object({ conversationId: id, userId: id }).strict(),
  handle: async (payload, ctx) => {
    await groupService.removeMember(ctx.userId, payload.conversationId, payload.userId);
    return {};
  },
});

export const groupLeaveHandler = defineHandler({
  event: "group_leave",
  schema: z.object({ conversationId: id }).strict(),
  handle: async (payload, ctx) => {
    await groupService.leave(ctx.userId, payload.conversationId);
    return {};
  },
});

export const groupSetRoleHandler = defineHandler({
  event: "group_set_role",
  schema: z.object({ conversationId: id, userId: id, role: z.enum(["admin", "member"]) }).strict(),
  handle: async (payload, ctx) => {
    await groupService.setRole(ctx.userId, payload.conversationId, payload.userId, payload.role);
    return {};
  },
});

export const groupTransferOwnershipHandler = defineHandler({
  event: "group_transfer_ownership",
  schema: z.object({ conversationId: id, userId: id }).strict(),
  handle: async (payload, ctx) => {
    await groupService.transferOwnership(ctx.userId, payload.conversationId, payload.userId);
    return {};
  },
});

export const groupInviteLinkHandler = defineHandler({
  event: "group_invite_link",
  schema: z.object({ conversationId: id, action: z.enum(["create", "revoke"]) }).strict(),
  handle: async (payload, ctx) => ({ inviteCode: await groupService.inviteLink(ctx.userId, payload.conversationId, payload.action) }),
});

export const groupJoinHandler = defineHandler({
  event: "group_join",
  schema: z.object({ inviteCode: z.string().regex(/^[A-Za-z0-9_-]{8,32}$/) }).strict(),
  handle: async (payload, ctx) => ({ conversation: await groupService.join(ctx.userId, payload.inviteCode) }),
});

export const groupHandlers = [
  groupCreateHandler,
  groupUpdateHandler,
  groupAddMembersHandler,
  groupRemoveMemberHandler,
  groupLeaveHandler,
  groupSetRoleHandler,
  groupTransferOwnershipHandler,
  groupInviteLinkHandler,
  groupJoinHandler,
];
