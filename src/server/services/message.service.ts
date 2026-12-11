import { Types, type ClientSession } from "mongoose";
import { runInTransaction } from "@/lib/database/mongoose";
import { getEnv } from "@/server/config/env";
import { iso, oid, toAttachmentDTO } from "@/server/dto";
import { AppError, badRequest, forbidden, notFound } from "@/server/errors";
import { AttachmentModel, type AttachmentDoc } from "@/server/models/attachment.model";
import { ConversationMemberModel, type ConversationMemberDoc } from "@/server/models/conversation-member.model";
import { ConversationModel, type ConversationDoc } from "@/server/models/conversation.model";
import { GroupModel, type GroupDoc } from "@/server/models/group.model";
import { MessageModel, type MessageDoc } from "@/server/models/message.model";
import { MessageReactionModel, StarredMessageModel } from "@/server/models/social.model";
import { UserModel } from "@/server/models/user.model";
import { emitToUser, emitToUsers } from "@/server/realtime/emitter";
import { audit } from "@/server/services/audit.service";
import { conversationService } from "@/server/services/conversation.service";
import { notificationService } from "@/server/services/notification.service";
import { receiptService } from "@/server/services/receipt.service";
import { userService } from "@/server/services/user.service";
import type { AttachmentKind, MemberDTO, MessageDTO, MessageType, ReactionSummary, SystemEvent, UserSummary } from "@/types/chat";
import type { MessageSendPayload } from "@/types/socket";

const MAX_PINNED = 20;
const MAX_FORWARD_TARGETS = 5;
const EMOJI_RE = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️)+$/u;

const TYPE_LABEL: Record<MessageType, string> = {
  text: "",
  image: "📷 Photo",
  video: "🎬 Video",
  audio: "🎵 Audio",
  voice: "🎤 Voice message",
  document: "📄 Document",
  location: "📍 Location",
  contact: "👤 Contact",
  system: "",
};

export function previewFor(type: MessageType, text: string, extra?: { fileName?: string; name?: string }): string {
  if (type === "text" || type === "system") return text.replace(/\s+/g, " ").trim().slice(0, 140);
  const label = type === "document" && extra?.fileName ? `📄 ${extra.fileName}` : TYPE_LABEL[type];
  const detail = type === "contact" && extra?.name ? `${label}: ${extra.name}` : label;
  const caption = text.trim();
  return (caption ? `${detail} · ${caption}` : detail).slice(0, 140);
}

function withinWindow(createdAt: Date, windowMs: number): boolean {
  return windowMs === 0 || Date.now() - createdAt.getTime() <= windowMs;
}

function isAdmin(member: ConversationMemberDoc): boolean {
  return member.role === "owner" || member.role === "admin";
}

function reactionSummary(counts: Map<string, number> | Record<string, number> | undefined): ReactionSummary[] {
  const entries = counts instanceof Map ? Array.from(counts.entries()) : Object.entries(counts ?? {});
  return entries
    .filter(([, count]) => count > 0)
    .map(([emoji, count]) => ({ emoji, count }))
    .sort((a, b) => b.count - a.count);
}

interface NewMessageData {
  type: MessageType;
  text: string;
  attachments: AttachmentDoc[];
  location: MessageDoc["location"];
  contact: MessageDoc["contact"];
  system: MessageDoc["system"];
  replyTo: MessageDoc["replyTo"];
  forwarded: boolean;
  forwardedFromMessageId: Types.ObjectId | null;
  announcement: boolean;
}

const ATTACHMENT_TYPES: Partial<Record<MessageType, AttachmentKind>> = {
  image: "image",
  video: "video",
  audio: "audio",
  voice: "voice",
  document: "document",
};

export const messageService = {
  /** Converts messages to DTOs, resolving attachments and (optionally) the viewer's reaction and star. */
  async toDTOs(messages: MessageDoc[], viewerId?: string): Promise<MessageDTO[]> {
    if (messages.length === 0) return [];
    const attachmentIds = messages.flatMap((m) => m.attachmentIds);
    const ids = messages.map((m) => m._id);
    const [attachments, myReactions, stars] = await Promise.all([
      attachmentIds.length ? AttachmentModel.find({ _id: { $in: attachmentIds } }).lean<AttachmentDoc[]>() : [],
      viewerId ? MessageReactionModel.find({ messageId: { $in: ids }, userId: oid(viewerId) }).lean() : [],
      viewerId ? StarredMessageModel.find({ messageId: { $in: ids }, userId: oid(viewerId) }, { messageId: 1 }).lean() : [],
    ]);
    const attachmentBy = new Map(attachments.map((a) => [a._id.toString(), a]));
    const reactionBy = new Map(myReactions.map((r) => [r.messageId.toString(), r.emoji]));
    const starred = new Set(stars.map((s) => s.messageId.toString()));

    return messages.map((m) => {
      const id = m._id.toString();
      const dto: MessageDTO = {
        id,
        conversationId: m.conversationId.toString(),
        seq: m.seq,
        senderId: m.senderId?.toString() ?? null,
        clientMessageId: m.clientMessageId,
        type: m.type,
        text: m.text,
        attachments: m.attachmentIds.flatMap((aid) => {
          const a = attachmentBy.get(aid.toString());
          return a ? [toAttachmentDTO(a)] : [];
        }),
        location: m.location ? { latitude: m.location.latitude, longitude: m.location.longitude, name: m.location.name } : null,
        contact: m.contact ? { userId: m.contact.userId?.toString() ?? null, name: m.contact.name, phone: m.contact.phone } : null,
        system: m.system
          ? {
              event: m.system.event,
              actorId: m.system.actorId?.toString() ?? null,
              targetIds: m.system.targetIds.map(String),
              value: m.system.value,
            }
          : null,
        replyTo: m.replyTo
          ? {
              messageId: m.replyTo.messageId.toString(),
              seq: m.replyTo.seq ?? 0,
              senderId: m.replyTo.senderId?.toString() ?? null,
              type: m.replyTo.type,
              preview: m.replyTo.preview,
              deleted: m.replyTo.deleted,
            }
          : null,
        forwarded: m.forwarded,
        reactions: reactionSummary(m.reactionCounts),
        announcement: m.announcement,
        editedAt: iso(m.editedAt),
        deletedAt: iso(m.deletedAt),
        pinnedAt: iso(m.pinnedAt),
        createdAt: m.createdAt.toISOString(),
      };
      if (viewerId) {
        dto.myReaction = reactionBy.get(id) ?? null;
        dto.starred = starred.has(id);
      }
      return dto;
    });
  },

  /** Loads a message the user may see (member, inside their visible range, not hidden for them). */
  async loadVisible(userId: string, messageId: string, opts: { requireActive?: boolean } = {}) {
    if (!Types.ObjectId.isValid(messageId)) throw notFound("Message");
    const message = await MessageModel.findById(messageId).lean<MessageDoc>();
    if (!message) throw notFound("Message");
    const ctx = opts.requireActive
      ? await conversationService.requireActiveMember(message.conversationId.toString(), userId)
      : await conversationService.getMembership(message.conversationId.toString(), userId);
    const range = conversationService.visibleRange(ctx.member);
    if (message.seq < range.from || message.seq > range.to || message.hiddenFor.some((h) => h.toString() === userId)) {
      throw notFound("Message");
    }
    return { message, ...ctx };
  },

  /**
   * Allocates the next sequence number and stores the message atomically
   * with the conversation's last-message snapshot.
   */
  async insert(
    conversationId: Types.ObjectId,
    senderId: string | null,
    clientMessageId: string | null,
    data: NewMessageData,
    session?: ClientSession,
  ): Promise<MessageDoc> {
    const run = async (s: ClientSession | undefined) => {
      const messageId = new Types.ObjectId();
      const now = new Date();
      const preview = previewFor(data.type, data.text, {
        fileName: data.attachments[0]?.fileName,
        name: data.contact?.name,
      });
      const conversation = await ConversationModel.findByIdAndUpdate(
        conversationId,
        { $inc: { lastSeq: 1 }, $set: { lastActivityAt: now } },
        { returnDocument: "after", session: s },
      ).lean<ConversationDoc>();
      if (!conversation) throw notFound("Conversation");
      const seq = conversation.lastSeq;

      const [created] = await MessageModel.create(
        [
          {
            _id: messageId,
            conversationId,
            seq,
            senderId: senderId ? oid(senderId) : null,
            clientMessageId,
            type: data.type,
            text: data.text,
            attachmentIds: data.attachments.map((a) => a._id),
            location: data.location,
            contact: data.contact,
            system: data.system,
            replyTo: data.replyTo,
            forwarded: data.forwarded,
            forwardedFromMessageId: data.forwardedFromMessageId,
            announcement: data.announcement,
            createdAt: now,
          },
        ],
        { session: s },
      );
      await ConversationModel.updateOne(
        { _id: conversationId },
        {
          $set: {
            lastMessage: { messageId, seq, senderId: senderId ? oid(senderId) : null, type: data.type, preview, createdAt: now, deleted: false },
          },
        },
        { session: s },
      );
      if (senderId) {
        // The sender has obviously seen their own message.
        await ConversationMemberModel.updateOne(
          { conversationId, userId: oid(senderId) },
          { $max: { lastReadSeq: seq, lastDeliveredSeq: seq }, $set: { lastReadAt: now } },
          { session: s },
        );
      }
      if (data.attachments.length) {
        await AttachmentModel.updateMany(
          { _id: { $in: data.attachments.map((a) => a._id) } },
          { $addToSet: { conversationIds: conversationId } },
          { session: s },
        );
      }
      return created!.toObject() as MessageDoc;
    };
    if (session) return run(session);
    return runInTransaction(run);
  },

  async broadcastNew(message: MessageDoc): Promise<MessageDTO> {
    const [dto] = await this.toDTOs([message]);
    const members = await conversationService.getActiveMemberIds(message.conversationId.toString());
    emitToUsers(members, "message_new", { message: dto! });
    return dto!;
  },

  async send(userId: string, input: MessageSendPayload): Promise<{ message: MessageDTO; duplicate: boolean }> {
    // Idempotency: a retried send returns the original message.
    const existing = await MessageModel.findOne({ senderId: oid(userId), clientMessageId: input.clientMessageId }).lean<MessageDoc>();
    if (existing) {
      if (existing.conversationId.toString() !== input.conversationId) {
        throw new AppError("CONFLICT", "This message id was already used in another conversation");
      }
      return { message: (await this.toDTOs([existing], userId))[0]!, duplicate: true };
    }

    const { conversation, member } = await conversationService.requireActiveMember(input.conversationId, userId);
    await this.assertMaySend(userId, conversation, member, input.announcement ?? false);

    const text = (input.text ?? "").trim();
    const data: NewMessageData = {
      type: input.type,
      text,
      attachments: [],
      location: null,
      contact: null,
      system: null,
      replyTo: null,
      forwarded: false,
      forwardedFromMessageId: null,
      announcement: !!input.announcement,
    };

    const expectedKind = ATTACHMENT_TYPES[input.type];
    if (expectedKind) {
      const ids = input.attachmentIds ?? [];
      if (ids.length === 0) throw badRequest("Attach a file to send");
      if (input.type === "voice" && ids.length !== 1) throw badRequest("A voice message has exactly one recording");
      const attachments = await AttachmentModel.find({
        _id: { $in: ids.map(oid) },
        ownerId: oid(userId),
        purpose: "message",
        status: "ready",
      }).lean<AttachmentDoc[]>();
      if (attachments.length !== new Set(ids).size) throw badRequest("One or more attachments are missing or still uploading");
      if (attachments.some((a) => a.kind !== expectedKind)) throw badRequest(`All attachments must be ${expectedKind} files`);
      // Keep the client's order.
      data.attachments = ids.map((id) => attachments.find((a) => a._id.toString() === id)!);
    } else if (input.attachmentIds?.length) {
      throw badRequest("This message type can't carry attachments");
    }

    if (input.type === "text" && !text) throw badRequest("Message can't be empty");
    if (input.type === "location") {
      if (!input.location) throw badRequest("Location is required");
      data.location = { latitude: input.location.latitude, longitude: input.location.longitude, name: input.location.name ?? "" };
    }
    if (input.type === "contact") {
      if (!input.contact) throw badRequest("Contact is required");
      let name = input.contact.name;
      let contactUserId: Types.ObjectId | null = null;
      if (input.contact.userId) {
        const shared = await UserModel.findOne({ _id: oid(input.contact.userId), deletedAt: null }, { name: 1 }).lean();
        if (!shared) throw notFound("Contact");
        contactUserId = shared._id;
        name = shared.name;
      }
      data.contact = { userId: contactUserId, name, phone: input.contact.phone ?? null };
    }

    if (input.replyToId) {
      const original = await MessageModel.findOne({ _id: oid(input.replyToId), conversationId: conversation._id }).lean<MessageDoc>();
      const range = conversationService.visibleRange(member);
      if (!original || original.seq < range.from) throw notFound("The message you replied to");
      data.replyTo = {
        messageId: original._id,
        seq: original.seq,
        senderId: original.senderId,
        type: original.type,
        preview: original.deletedAt ? "" : previewFor(original.type, original.text, { name: original.contact?.name }),
        deleted: !!original.deletedAt,
      };
    }

    let message: MessageDoc;
    try {
      message = await this.insert(conversation._id, userId, input.clientMessageId, data);
    } catch (error) {
      if ((error as { code?: number }).code === 11000) {
        // A concurrent retry with the same idempotency key won the race.
        const winner = await MessageModel.findOne({ senderId: oid(userId), clientMessageId: input.clientMessageId }).lean<MessageDoc>();
        if (winner) return { message: (await this.toDTOs([winner], userId))[0]!, duplicate: true };
      }
      throw error;
    }

    const dto = await this.broadcastNew(message);
    void receiptService.broadcast(conversation._id.toString(), userId, "conversation_read");
    if (data.announcement && conversation.groupId) {
      const group = await GroupModel.findById(conversation.groupId, { name: 1 }).lean();
      const members = await conversationService.getActiveMemberIds(conversation._id.toString());
      await notificationService.create(
        members.filter((id) => id !== userId),
        {
          type: "group_announcement",
          actorId: userId,
          conversationId: conversation._id.toString(),
          referenceId: message._id.toString(),
          text: `New announcement in ${group?.name ?? "a group"}: ${previewFor(message.type, message.text)}`,
        },
      );
    }
    return { message: { ...dto, myReaction: null, starred: false }, duplicate: false };
  },

  async assertMaySend(userId: string, conversation: ConversationDoc, member: ConversationMemberDoc, announcement: boolean) {
    if (conversation.type === "private") {
      const peer = conversation.participantIds.map(String).find((id) => id !== userId)!;
      if (await userService.isBlockedEitherWay(userId, peer)) throw forbidden("You can't message this person");
      const peerUser = await UserModel.findById(peer, { deletedAt: 1 }).lean();
      if (!peerUser || peerUser.deletedAt) throw forbidden("This account no longer exists");
      if (announcement) throw badRequest("Announcements are only available in groups");
      return;
    }
    const group = await GroupModel.findById(conversation.groupId).lean<GroupDoc>();
    if (!group) throw notFound("Group");
    if ((group.settings.sendPolicy === "admins" || announcement) && !isAdmin(member)) {
      throw forbidden(announcement ? "Only admins can post announcements" : "Only admins can send messages in this group");
    }
  },

  /** Inserts and broadcasts a system message (group events). */
  async system(
    conversationId: Types.ObjectId,
    event: SystemEvent,
    actorId: string | null,
    targetIds: string[] = [],
    value = "",
    session?: ClientSession,
  ): Promise<MessageDoc> {
    const names = await this.systemNames(actorId, targetIds);
    const message = await this.insert(
      conversationId,
      null,
      null,
      {
        type: "system",
        text: describeSystemEvent(event, names.actor, names.targets, value),
        attachments: [],
        location: null,
        contact: null,
        system: { event, actorId: actorId ? oid(actorId) : null, targetIds: targetIds.map(oid), value },
        replyTo: null,
        forwarded: false,
        forwardedFromMessageId: null,
        announcement: false,
      },
      session,
    );
    if (!session) await this.broadcastNew(message);
    return message;
  },

  async systemNames(actorId: string | null, targetIds: string[]): Promise<{ actor: string; targets: string[] }> {
    const ids = [...(actorId ? [actorId] : []), ...targetIds];
    const users = await UserModel.find({ _id: { $in: ids.map(oid) } }, { name: 1 }).lean();
    const by = new Map(users.map((u) => [u._id.toString(), u.name]));
    return { actor: actorId ? (by.get(actorId) ?? "Someone") : "Someone", targets: targetIds.map((id) => by.get(id) ?? "someone") };
  },

  async edit(userId: string, messageId: string, text: string): Promise<MessageDTO> {
    const { message, conversation } = await this.loadVisible(userId, messageId, { requireActive: true });
    if (message.senderId?.toString() !== userId) throw forbidden("You can only edit your own messages");
    if (message.deletedAt) throw badRequest("This message was deleted");
    if (message.type === "system" || message.type === "location" || message.type === "contact") {
      throw badRequest("This message can't be edited");
    }
    const trimmed = text.trim();
    if (message.type === "text" && !trimmed) throw badRequest("Message can't be empty");
    const windowMs = getEnv().MESSAGE_EDIT_WINDOW_MINUTES * 60_000;
    if (!withinWindow(message.createdAt, windowMs)) throw forbidden("This message can no longer be edited");
    if (trimmed === message.text) return (await this.toDTOs([message], userId))[0]!;

    const now = new Date();
    const updated = await MessageModel.findByIdAndUpdate(
      message._id,
      {
        $set: { text: trimmed, editedAt: now },
        $push: { editHistory: { $each: [{ text: message.text, editedAt: now }], $slice: -10 } },
      },
      { returnDocument: "after" },
    ).lean<MessageDoc>();
    if (conversation.lastMessage?.messageId.toString() === messageId) {
      await ConversationModel.updateOne(
        { _id: conversation._id, "lastMessage.messageId": message._id },
        { $set: { "lastMessage.preview": previewFor(updated!.type, trimmed, { name: updated!.contact?.name }) } },
      );
    }
    const [dto] = await this.toDTOs([updated!]);
    emitToUsers(await conversationService.getActiveMemberIds(conversation._id.toString()), "message_edited", { message: dto! });
    return (await this.toDTOs([updated!], userId))[0]!;
  },

  async remove(userId: string, messageId: string, scope: "me" | "everyone", meta?: { ip: string | null }): Promise<void> {
    const { message, conversation, member } = await this.loadVisible(userId, messageId);
    const conversationId = conversation._id.toString();

    if (scope === "me") {
      await MessageModel.updateOne({ _id: message._id }, { $addToSet: { hiddenFor: oid(userId) } });
      emitToUser(userId, "message_deleted", { conversationId, messageId, scope: "me" });
      return;
    }

    if (message.deletedAt) return;
    if (member.status !== "active") throw forbidden("You're no longer a member of this conversation");
    const isSender = message.senderId?.toString() === userId;
    const moderator = conversation.type === "group" && isAdmin(member);
    if (!isSender && !moderator) throw forbidden("You can only delete your own messages for everyone");
    if (message.type === "system") throw badRequest("System messages can't be deleted");
    const windowMs = getEnv().MESSAGE_DELETE_WINDOW_HOURS * 3_600_000;
    if (isSender && !moderator && !withinWindow(message.createdAt, windowMs)) {
      throw forbidden("This message is too old to delete for everyone");
    }

    await MessageModel.updateOne(
      { _id: message._id },
      {
        $set: {
          deletedAt: new Date(),
          deletedBy: oid(userId),
          text: "",
          attachmentIds: [],
          location: null,
          contact: null,
          reactionCounts: {},
          pinnedAt: null,
          pinnedBy: null,
          editHistory: [],
        },
      },
    );
    await Promise.all([
      MessageReactionModel.deleteMany({ messageId: message._id }),
      MessageModel.updateMany({ "replyTo.messageId": message._id }, { $set: { "replyTo.deleted": true, "replyTo.preview": "" } }),
      ConversationModel.updateOne(
        { _id: conversation._id, "lastMessage.messageId": message._id },
        { $set: { "lastMessage.deleted": true, "lastMessage.preview": "" } },
      ),
    ]);
    if (message.attachmentIds.length) {
      const { uploadService } = await import("@/server/services/upload.service");
      await uploadService.releaseAttachments(message.attachmentIds, conversation._id);
    }
    await audit({
      actorId: userId,
      action: "message.deleted_for_everyone",
      targetType: "message",
      targetId: messageId,
      ip: meta?.ip ?? null,
      metadata: { conversationId, senderId: message.senderId?.toString() ?? null, moderated: !isSender },
    });
    emitToUsers(await conversationService.getActiveMemberIds(conversationId), "message_deleted", {
      conversationId,
      messageId,
      scope: "everyone",
    });
  },

  async forward(userId: string, messageId: string, conversationIds: string[]): Promise<MessageDTO[]> {
    const targets = Array.from(new Set(conversationIds));
    if (targets.length === 0 || targets.length > MAX_FORWARD_TARGETS) {
      throw badRequest(`Choose between 1 and ${MAX_FORWARD_TARGETS} conversations`);
    }
    const { message } = await this.loadVisible(userId, messageId);
    if (message.deletedAt || message.type === "system") throw badRequest("This message can't be forwarded");
    const attachments = message.attachmentIds.length
      ? await AttachmentModel.find({ _id: { $in: message.attachmentIds }, status: "ready" }).lean<AttachmentDoc[]>()
      : [];

    const results: MessageDTO[] = [];
    for (const targetId of targets) {
      // Access to every target is checked exactly as for a normal send.
      const { conversation, member } = await conversationService.requireActiveMember(targetId, userId);
      await this.assertMaySend(userId, conversation, member, false);
      const created = await this.insert(conversation._id, userId, null, {
        type: message.type,
        text: message.text,
        attachments,
        location: message.location,
        contact: message.contact,
        system: null,
        replyTo: null,
        forwarded: true,
        forwardedFromMessageId: message._id,
        announcement: false,
      });
      const dto = await this.broadcastNew(created);
      void receiptService.broadcast(conversation._id.toString(), userId, "conversation_read");
      results.push({ ...dto, myReaction: null, starred: false });
    }
    return results;
  },

  async react(userId: string, messageId: string, emoji: string | null): Promise<{ reactions: ReactionSummary[]; myReaction: string | null }> {
    if (emoji !== null && (emoji.length > 16 || !EMOJI_RE.test(emoji))) throw badRequest("Pick an emoji");
    const { message, conversation } = await this.loadVisible(userId, messageId, { requireActive: true });
    if (message.deletedAt || message.type === "system") throw badRequest("You can't react to this message");

    let previous: string | null = null;
    if (emoji === null) {
      const removed = await MessageReactionModel.findOneAndDelete({ messageId: message._id, userId: oid(userId) }).lean();
      previous = removed?.emoji ?? null;
    } else {
      const before = await MessageReactionModel.findOneAndUpdate(
        { messageId: message._id, userId: oid(userId) },
        { $set: { emoji, conversationId: conversation._id }, $setOnInsert: { messageId: message._id, userId: oid(userId) } },
        { upsert: true },
      ).lean();
      previous = before?.emoji ?? null;
    }

    // Recount from the source of truth so concurrent reactions never drift.
    const counts = await MessageReactionModel.aggregate<{ _id: string; count: number }>([
      { $match: { messageId: message._id } },
      { $group: { _id: "$emoji", count: { $sum: 1 } } },
    ]);
    const map = Object.fromEntries(counts.map((c) => [c._id, c.count]));
    await MessageModel.updateOne({ _id: message._id }, { $set: { reactionCounts: map } });
    const reactions = reactionSummary(map);

    const conversationId = conversation._id.toString();
    emitToUsers(await conversationService.getActiveMemberIds(conversationId), "message_reaction_updated", {
      conversationId,
      messageId,
      reactions,
      userId,
      emoji,
    });

    const authorId = message.senderId?.toString();
    if (emoji && emoji !== previous && authorId && authorId !== userId) {
      const actor = await UserModel.findById(userId, { name: 1 }).lean();
      await notificationService.create([authorId], {
        type: "message_reaction",
        actorId: userId,
        conversationId,
        referenceId: messageId,
        text: `${actor?.name ?? "Someone"} reacted ${emoji} to: ${previewFor(message.type, message.text)}`,
      });
    }
    return { reactions, myReaction: emoji };
  },

  async pin(userId: string, messageId: string, pinned: boolean): Promise<void> {
    const { message, conversation, member } = await this.loadVisible(userId, messageId, { requireActive: true });
    if (conversation.type === "group") {
      const group = await GroupModel.findById(conversation.groupId, { settings: 1 }).lean<GroupDoc>();
      if (group?.settings.editInfoPolicy === "admins" && !isAdmin(member)) throw forbidden("Only admins can pin messages");
    }
    if (message.deletedAt || message.type === "system") throw badRequest("This message can't be pinned");
    if (pinned) {
      const count = await MessageModel.countDocuments({ conversationId: conversation._id, pinnedAt: { $ne: null } });
      if (!message.pinnedAt && count >= MAX_PINNED) throw badRequest(`You can pin up to ${MAX_PINNED} messages`);
    }
    await MessageModel.updateOne(
      { _id: message._id },
      { $set: pinned ? { pinnedAt: new Date(), pinnedBy: oid(userId) } : { pinnedAt: null, pinnedBy: null } },
    );
    const conversationId = conversation._id.toString();
    emitToUsers(await conversationService.getActiveMemberIds(conversationId), "message_pinned", {
      conversationId,
      messageId,
      pinned,
      by: userId,
    });
  },

  async star(userId: string, messageId: string, starred: boolean): Promise<void> {
    const { message, conversation } = await this.loadVisible(userId, messageId);
    if (starred) {
      await StarredMessageModel.updateOne(
        { userId: oid(userId), messageId: message._id },
        { $setOnInsert: { userId: oid(userId), messageId: message._id, conversationId: conversation._id } },
        { upsert: true },
      );
    } else {
      await StarredMessageModel.deleteOne({ userId: oid(userId), messageId: message._id });
    }
    emitToUser(userId, "message_starred", { conversationId: conversation._id.toString(), messageId, starred });
  },

  /**
   * Cursor-paginated history. `before`/`after` are sequence numbers;
   * `around` returns a window centred on one message (used to jump to search results).
   */
  async history(
    userId: string,
    conversationId: string,
    q: { before?: number; after?: number; around?: number; limit?: number },
  ): Promise<{ messages: MessageDTO[]; hasMoreBefore: boolean; hasMoreAfter: boolean }> {
    const { member, conversation } = await conversationService.getMembership(conversationId, userId);
    const range = conversationService.visibleRange(member);
    const limit = Math.min(Math.max(q.limit ?? 40, 1), 100);
    const base = { conversationId: conversation._id, hiddenFor: { $ne: oid(userId) } };

    const fetchBefore = async (beforeSeq: number, n: number) =>
      MessageModel.find({ ...base, seq: { $gte: range.from, $lt: Math.min(beforeSeq, range.to + 1) } })
        .sort({ seq: -1 })
        .limit(n + 1)
        .lean<MessageDoc[]>();
    const fetchAfter = async (afterSeq: number, n: number) =>
      MessageModel.find({ ...base, seq: { $gt: Math.max(afterSeq, range.from - 1), $lte: range.to } })
        .sort({ seq: 1 })
        .limit(n + 1)
        .lean<MessageDoc[]>();

    let messages: MessageDoc[];
    let hasMoreBefore = false;
    let hasMoreAfter = false;
    if (q.after !== undefined) {
      const rows = await fetchAfter(q.after, limit);
      hasMoreAfter = rows.length > limit;
      messages = rows.slice(0, limit);
      hasMoreBefore = true;
    } else if (q.around !== undefined) {
      const half = Math.floor(limit / 2);
      const [older, newer] = await Promise.all([fetchBefore(q.around, half), fetchAfter(q.around - 1, half)]);
      hasMoreBefore = older.length > half;
      hasMoreAfter = newer.length > half;
      messages = [...older.slice(0, half).reverse(), ...newer.slice(0, half)];
    } else {
      const rows = await fetchBefore(q.before ?? Number.MAX_SAFE_INTEGER, limit);
      hasMoreBefore = rows.length > limit;
      messages = rows.slice(0, limit).reverse();
    }
    return { messages: await this.toDTOs(messages, userId), hasMoreBefore, hasMoreAfter };
  },

  async media(
    userId: string,
    conversationId: string,
    kind: "media" | "files" | "audio" | "links",
    beforeSeq?: number,
  ): Promise<{ messages: MessageDTO[]; nextCursor: number | null }> {
    const { member, conversation } = await conversationService.getMembership(conversationId, userId);
    const range = conversationService.visibleRange(member);
    const types: Record<typeof kind, MessageType[]> = {
      media: ["image", "video"],
      files: ["document"],
      audio: ["audio", "voice"],
      links: ["text"],
    };
    const filter: Record<string, unknown> = {
      conversationId: conversation._id,
      type: { $in: types[kind] },
      deletedAt: null,
      hiddenFor: { $ne: oid(userId) },
      seq: { $gte: range.from, $lte: Math.min(range.to, (beforeSeq ?? Number.MAX_SAFE_INTEGER) - 1) },
    };
    if (kind === "links") filter.text = /https?:\/\//i;
    const rows = await MessageModel.find(filter).sort({ seq: -1 }).limit(31).lean<MessageDoc[]>();
    const page = rows.slice(0, 30);
    return { messages: await this.toDTOs(page, userId), nextCursor: rows.length > 30 ? page.at(-1)!.seq : null };
  },

  async pinned(userId: string, conversationId: string): Promise<MessageDTO[]> {
    const { member, conversation } = await conversationService.getMembership(conversationId, userId);
    const range = conversationService.visibleRange(member);
    const rows = await MessageModel.find({
      conversationId: conversation._id,
      pinnedAt: { $ne: null },
      seq: { $gte: range.from, $lte: range.to },
      hiddenFor: { $ne: oid(userId) },
    })
      .sort({ pinnedAt: -1 })
      .limit(MAX_PINNED)
      .lean<MessageDoc[]>();
    return this.toDTOs(rows, userId);
  },

  async starredList(userId: string): Promise<MessageDTO[]> {
    const stars = await StarredMessageModel.find({ userId: oid(userId) }).sort({ createdAt: -1 }).limit(200).lean();
    const memberships = await ConversationMemberModel.find({ userId: oid(userId) }).lean<ConversationMemberDoc[]>();
    const memberBy = new Map(memberships.map((m) => [m.conversationId.toString(), m]));
    const rows = await MessageModel.find({ _id: { $in: stars.map((s) => s.messageId) }, deletedAt: null }).lean<MessageDoc[]>();
    const visible = rows.filter((m) => {
      const member = memberBy.get(m.conversationId.toString());
      if (!member) return false;
      const range = conversationService.visibleRange(member);
      return m.seq >= range.from && m.seq <= range.to;
    });
    const order = new Map(stars.map((s, i) => [s.messageId.toString(), i]));
    visible.sort((a, b) => order.get(a._id.toString())! - order.get(b._id.toString())!);
    return this.toDTOs(visible, userId);
  },

  /** Who has received / read a message (message info view). */
  async receipts(userId: string, messageId: string): Promise<{ readBy: MemberDTO[]; deliveredTo: MemberDTO[] }> {
    const { message, conversation } = await this.loadVisible(userId, messageId);
    if (message.senderId?.toString() !== userId) throw forbidden("Only the sender can see message info");
    const detail = await conversationService.get(userId, conversation._id.toString());
    const others = detail.members.filter((m) => m.user.id !== userId && m.status === "active");
    return {
      readBy: others.filter((m) => m.lastReadSeq >= message.seq),
      deliveredTo: others.filter((m) => m.lastReadSeq < message.seq && m.lastDeliveredSeq >= message.seq),
    };
  },

  async reactionsFor(userId: string, messageId: string): Promise<Array<{ emoji: string; user: UserSummary }>> {
    const { message } = await this.loadVisible(userId, messageId);
    const rows = await MessageReactionModel.find({ messageId: message._id }).sort({ createdAt: 1 }).limit(500).lean();
    const { loadUserSummaries } = await import("@/server/dto");
    const users = await loadUserSummaries(rows.map((r) => r.userId.toString()));
    return rows.map((r) => ({ emoji: r.emoji, user: users.get(r.userId.toString())! }));
  },
};

export function describeSystemEvent(event: SystemEvent, actor: string, targets: string[], value: string): string {
  const list = targets.join(", ");
  switch (event) {
    case "group_created":
      return `${actor} created the group "${value}"`;
    case "member_added":
      return `${actor} added ${list}`;
    case "member_joined":
      return `${actor} joined using an invite link`;
    case "member_removed":
      return `${actor} removed ${list}`;
    case "member_left":
      return `${actor} left`;
    case "role_changed":
      return value === "admin" ? `${actor} made ${list} an admin` : `${actor} removed ${list} as admin`;
    case "ownership_transferred":
      return `${actor} transferred ownership to ${list}`;
    case "group_renamed":
      return `${actor} renamed the group to "${value}"`;
    case "group_description_changed":
      return `${actor} changed the group description`;
    case "group_avatar_changed":
      return `${actor} changed the group photo`;
    case "group_settings_changed":
      return `${actor} changed the group settings`;
  }
}
