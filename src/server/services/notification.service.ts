import { Types } from "mongoose";
import { iso, loadUserSummaries, oid } from "@/server/dto";
import { NotificationModel, type NotificationDoc } from "@/server/models/notification.model";
import { UserSettingsModel } from "@/server/models/user-settings.model";
import { emitToUser } from "@/server/realtime/emitter";
import type { NotificationDTO, NotificationType } from "@/types/chat";

export interface NewNotification {
  type: NotificationType;
  actorId?: string | null;
  conversationId?: string | null;
  referenceId?: string | null;
  text: string;
}

/** Which preference switch controls each notification type. */
const PREFERENCE: Record<NotificationType, "messages" | "groups" | "calls" | "reactions"> = {
  new_message: "messages",
  group_invitation: "groups",
  group_member_added: "groups",
  group_announcement: "groups",
  message_reaction: "reactions",
  missed_call: "calls",
  incoming_call: "calls",
};

/**
 * Persistent in-app notifications (group events, reactions, missed calls,
 * announcements). Ordinary chat messages are not stored as notifications:
 * the unread counters and live `message_new` events already cover them.
 */
export const notificationService = {
  async create(recipientIds: string[], data: NewNotification): Promise<void> {
    const unique = Array.from(new Set(recipientIds)).filter((id) => Types.ObjectId.isValid(id));
    if (unique.length === 0) return;
    const pref = PREFERENCE[data.type];
    const optedOut = await UserSettingsModel.find(
      { userId: { $in: unique.map(oid) }, [`notifications.${pref}`]: false },
      { userId: 1 },
    ).lean();
    const muted = new Set(optedOut.map((s) => s.userId.toString()));
    const recipients = unique.filter((id) => !muted.has(id));
    if (recipients.length === 0) return;

    const docs = await NotificationModel.insertMany(
      recipients.map((recipientId) => ({
        recipientId: oid(recipientId),
        actorId: data.actorId ? oid(data.actorId) : null,
        type: data.type,
        conversationId: data.conversationId ? oid(data.conversationId) : null,
        referenceId: data.referenceId ? oid(data.referenceId) : null,
        text: data.text.slice(0, 300),
      })),
    );
    const dtos = await this.toDTOs(docs.map((d) => d.toObject() as NotificationDoc));
    for (const dto of dtos) {
      const recipient = docs.find((d) => d._id.toString() === dto.id)!.recipientId.toString();
      emitToUser(recipient, "notification_new", { notification: dto });
      emitToUser(recipient, "notification_count_update", { unreadCount: await this.unreadCount(recipient) });
    }
  },

  async toDTOs(docs: NotificationDoc[]): Promise<NotificationDTO[]> {
    const actors = await loadUserSummaries(docs.flatMap((d) => (d.actorId ? [d.actorId.toString()] : [])));
    return docs.map((d) => ({
      id: d._id.toString(),
      type: d.type,
      actor: d.actorId ? (actors.get(d.actorId.toString()) ?? null) : null,
      conversationId: d.conversationId?.toString() ?? null,
      referenceId: d.referenceId?.toString() ?? null,
      text: d.text,
      readAt: iso(d.readAt),
      createdAt: d.createdAt.toISOString(),
    }));
  },

  async list(userId: string, cursor?: string): Promise<{ items: NotificationDTO[]; nextCursor: string | null; unreadCount: number }> {
    const filter: Record<string, unknown> = { recipientId: oid(userId) };
    if (cursor) filter.createdAt = { $lt: new Date(cursor) };
    const rows = await NotificationModel.find(filter).sort({ createdAt: -1 }).limit(31).lean<NotificationDoc[]>();
    const page = rows.slice(0, 30);
    return {
      items: await this.toDTOs(page),
      nextCursor: rows.length > 30 ? page.at(-1)!.createdAt.toISOString() : null,
      unreadCount: await this.unreadCount(userId),
    };
  },

  async unreadCount(userId: string): Promise<number> {
    return NotificationModel.countDocuments({ recipientId: oid(userId), readAt: null });
  },

  async markRead(userId: string, input: { ids?: string[]; all?: boolean }): Promise<number> {
    const filter: Record<string, unknown> = { recipientId: oid(userId), readAt: null };
    if (!input.all) filter._id = { $in: (input.ids ?? []).filter((id) => Types.ObjectId.isValid(id)).map(oid) };
    await NotificationModel.updateMany(filter, { $set: { readAt: new Date() } });
    const unreadCount = await this.unreadCount(userId);
    emitToUser(userId, "notification_count_update", { unreadCount });
    return unreadCount;
  },
};
