import { Types } from "mongoose";
import { runInTransaction } from "@/lib/database/mongoose";
import { getRedis } from "@/lib/redis/client";
import { REDIS_KEY_PREFIX } from "@/server/config/constants";
import { avatarUrl, iso, loadUserSummaries, oid } from "@/server/dto";
import { AppError, forbidden, notFound } from "@/server/errors";
import { ConversationMemberModel, type ConversationMemberDoc } from "@/server/models/conversation-member.model";
import { ConversationModel, type ConversationDoc } from "@/server/models/conversation.model";
import { GroupModel, type GroupDoc } from "@/server/models/group.model";
import { BlockedUserModel } from "@/server/models/social.model";
import { UserModel } from "@/server/models/user.model";
import { emitToUser } from "@/server/realtime/emitter";
import type { ConversationDetailDTO, ConversationDTO, MemberDTO } from "@/types/chat";

const MEMBERS_CACHE_TTL_S = 600;
const membersKey = (conversationId: string) => `${REDIS_KEY_PREFIX}conv:members:${conversationId}`;

export const privateKeyFor = (a: string, b: string) => [a, b].sort().join(":");

export interface MembershipContext {
  conversation: ConversationDoc;
  member: ConversationMemberDoc;
}

export const conversationService = {
  /**
   * Active member ids, cached in Redis (typing indicators and fan-out are
   * hot paths). Invalidated on every membership change.
   */
  async getActiveMemberIds(conversationId: string): Promise<string[]> {
    const redis = getRedis();
    const cached = await redis.smembers(membersKey(conversationId));
    if (cached.length > 0) return cached;
    const members = await ConversationMemberModel.find(
      { conversationId: oid(conversationId), status: "active" },
      { userId: 1 },
    ).lean();
    const ids = members.map((m) => m.userId.toString());
    if (ids.length > 0) {
      await redis.multi().sadd(membersKey(conversationId), ...ids).expire(membersKey(conversationId), MEMBERS_CACHE_TTL_S).exec();
    }
    return ids;
  },

  async invalidateMembers(conversationId: string): Promise<void> {
    await getRedis().del(membersKey(conversationId));
  },

  /**
   * Loads the conversation and the caller's membership. Non-members get
   * NOT_FOUND so conversation ids can't be probed.
   */
  async getMembership(conversationId: string, userId: string): Promise<MembershipContext> {
    if (!Types.ObjectId.isValid(conversationId)) throw notFound("Conversation");
    const [conversation, member] = await Promise.all([
      ConversationModel.findById(conversationId).lean<ConversationDoc>(),
      ConversationMemberModel.findOne({ conversationId: oid(conversationId), userId: oid(userId) }).lean<ConversationMemberDoc>(),
    ]);
    if (!conversation || !member) throw notFound("Conversation");
    return { conversation, member };
  },

  /** Like getMembership, but the caller must still be an active member (to send, react, etc.). */
  async requireActiveMember(conversationId: string, userId: string): Promise<MembershipContext> {
    const ctx = await this.getMembership(conversationId, userId);
    if (ctx.member.status !== "active") throw forbidden("You're no longer a member of this conversation");
    return ctx;
  },

  /** Inclusive seq range of messages a member may see. */
  visibleRange(member: ConversationMemberDoc): { from: number; to: number } {
    return { from: member.historyFromSeq + 1, to: member.leftAtSeq ?? Number.MAX_SAFE_INTEGER };
  },

  async getOrCreatePrivate(userId: string, otherId: string): Promise<ConversationDTO> {
    if (userId === otherId) throw new AppError("VALIDATION_ERROR", "You can't start a chat with yourself");
    if (!Types.ObjectId.isValid(otherId)) throw notFound("User");
    const other = await UserModel.findOne({ _id: oid(otherId), deletedAt: null }, { _id: 1 }).lean();
    if (!other) throw notFound("User");

    const key = privateKeyFor(userId, otherId);
    let conversation = await ConversationModel.findOne({ privateKey: key }).lean<ConversationDoc>();
    if (!conversation) {
      const blocked = await BlockedUserModel.exists({
        $or: [
          { blockerId: oid(userId), blockedId: oid(otherId) },
          { blockerId: oid(otherId), blockedId: oid(userId) },
        ],
      });
      if (blocked) throw forbidden("You can't message this person");
      try {
        await runInTransaction(async (session) => {
          const [created] = await ConversationModel.create(
            [{ type: "private", participantIds: [oid(userId), oid(otherId)], privateKey: key, createdBy: oid(userId) }],
            { session },
          );
          await ConversationMemberModel.create(
            [userId, otherId].map((id) => ({ conversationId: created!._id, userId: oid(id), type: "private", role: "member" })),
            { session, ordered: true },
          );
        });
      } catch (error) {
        // Another request created it concurrently — fall through and read it.
        if ((error as { code?: number }).code !== 11000) throw error;
      }
      conversation = await ConversationModel.findOne({ privateKey: key }).lean<ConversationDoc>();
      if (!conversation) throw new AppError("INTERNAL_ERROR", "Could not create the conversation");
      const dto = (await this.toDTOs(userId, [conversation]))[0]!;
      emitToUser(userId, "conversation_created", { conversation: dto });
      return dto;
    }
    return (await this.toDTOs(userId, [conversation]))[0]!;
  },

  async list(userId: string, options: { cursor?: string; limit?: number } = {}): Promise<{ items: ConversationDTO[]; nextCursor: string | null }> {
    const limit = Math.min(options.limit ?? 30, 100);
    const memberships = await ConversationMemberModel.find({ userId: oid(userId) }, { conversationId: 1 }).lean();
    const filter: Record<string, unknown> = {
      _id: { $in: memberships.map((m) => m.conversationId) },
      // Empty private chats only show for whoever opened them.
      $or: [{ type: "group" }, { lastSeq: { $gt: 0 } }, { createdBy: oid(userId) }],
    };
    if (options.cursor) filter.lastActivityAt = { $lt: new Date(options.cursor) };
    const conversations = await ConversationModel.find(filter)
      .sort({ lastActivityAt: -1 })
      .limit(limit + 1)
      .lean<ConversationDoc[]>();
    const page = conversations.slice(0, limit);
    const items = await this.toDTOs(userId, page);
    const last = page.at(-1);
    return { items, nextCursor: conversations.length > limit && last ? last.lastActivityAt.toISOString() : null };
  },

  async get(userId: string, conversationId: string): Promise<ConversationDetailDTO> {
    const { conversation } = await this.getMembership(conversationId, userId);
    const [dto] = await this.toDTOs(userId, [conversation]);
    const members = await ConversationMemberModel.find({
      conversationId: conversation._id,
      ...(conversation.type === "group" ? { status: "active" } : {}),
    }).lean<ConversationMemberDoc[]>();
    const users = await loadUserSummaries(members.map((m) => m.userId.toString()));
    const roleOrder = { owner: 0, admin: 1, member: 2 } as const;
    const memberDTOs: MemberDTO[] = members
      .map((m) => ({
        user: users.get(m.userId.toString())!,
        role: m.role,
        status: m.status,
        joinedAt: m.joinedAt.toISOString(),
        lastReadSeq: m.lastReadSeq,
        lastDeliveredSeq: m.lastDeliveredSeq,
      }))
      .sort((a, b) => roleOrder[a.role] - roleOrder[b.role] || a.user.name.localeCompare(b.user.name));
    return { ...dto!, members: memberDTOs };
  },

  async getDTO(userId: string, conversationId: string): Promise<ConversationDTO> {
    const { conversation } = await this.getMembership(conversationId, userId);
    return (await this.toDTOs(userId, [conversation]))[0]!;
  },

  async mute(userId: string, conversationId: string, until: Date | null): Promise<void> {
    const { member } = await this.getMembership(conversationId, userId);
    await ConversationMemberModel.updateOne({ _id: member._id }, { $set: { mutedUntil: until } });
    emitToUser(userId, "conversation_updated", { conversationId });
  },

  /** Builds per-viewer DTOs for many conversations with a fixed number of queries. */
  async toDTOs(userId: string, conversations: ConversationDoc[]): Promise<ConversationDTO[]> {
    if (conversations.length === 0) return [];
    const ids = conversations.map((c) => c._id);
    const groupIds = conversations.flatMap((c) => (c.groupId ? [c.groupId] : []));
    const peerIds = conversations.flatMap((c) =>
      c.type === "private" ? c.participantIds.map(String).filter((id) => id !== userId) : [],
    );

    const [myMembers, cursors, groups, peers, blocks] = await Promise.all([
      ConversationMemberModel.find({ conversationId: { $in: ids }, userId: oid(userId) }).lean<ConversationMemberDoc[]>(),
      ConversationMemberModel.aggregate<{ _id: Types.ObjectId; read: number; delivered: number }>([
        { $match: { conversationId: { $in: ids }, status: "active" } },
        { $group: { _id: "$conversationId", read: { $min: "$lastReadSeq" }, delivered: { $min: "$lastDeliveredSeq" } } },
      ]),
      groupIds.length ? GroupModel.find({ _id: { $in: groupIds } }).lean<GroupDoc[]>() : Promise.resolve([] as GroupDoc[]),
      loadUserSummaries(peerIds),
      peerIds.length
        ? BlockedUserModel.find({
            $or: [
              { blockerId: oid(userId), blockedId: { $in: peerIds.map(oid) } },
              { blockedId: oid(userId), blockerId: { $in: peerIds.map(oid) } },
            ],
          }).lean()
        : Promise.resolve([]),
    ]);

    const memberBy = new Map(myMembers.map((m) => [m.conversationId.toString(), m]));
    const cursorBy = new Map(cursors.map((c) => [c._id.toString(), c]));
    const groupBy = new Map(groups.map((g) => [g._id.toString(), g]));
    const blockedPeers = new Set(blocks.flatMap((b) => [b.blockerId.toString(), b.blockedId.toString()]));

    return conversations.flatMap((c) => {
      const id = c._id.toString();
      const me = memberBy.get(id);
      if (!me) return [];
      const cursor = cursorBy.get(id);
      const upper = me.leftAtSeq ?? c.lastSeq;
      const readFloor = Math.max(me.lastReadSeq, me.historyFromSeq);
      const peerId = c.type === "private" ? c.participantIds.map(String).find((p) => p !== userId) : undefined;
      const peer = peerId ? (peers.get(peerId) ?? null) : null;
      const group = c.groupId ? groupBy.get(c.groupId.toString()) : undefined;
      const isAdmin = me.role === "owner" || me.role === "admin";
      const lastVisible = c.lastMessage && c.lastMessage.seq <= upper && c.lastMessage.seq > me.historyFromSeq;

      const dto: ConversationDTO = {
        id,
        type: c.type,
        title: group?.name ?? peer?.name ?? "Conversation",
        avatarUrl: group ? avatarUrl(group.avatarAttachmentId) : (peer?.avatarUrl ?? null),
        peer,
        group: group
          ? {
              id: group._id.toString(),
              name: group.name,
              description: group.description,
              avatarUrl: avatarUrl(group.avatarAttachmentId),
              ownerId: group.ownerId.toString(),
              memberCount: group.memberCount,
              settings: group.settings,
              myRole: me.role,
              inviteCode: isAdmin && me.status === "active" ? group.inviteCode : null,
            }
          : null,
        lastMessage:
          c.lastMessage && lastVisible
            ? {
                messageId: c.lastMessage.messageId.toString(),
                seq: c.lastMessage.seq,
                senderId: c.lastMessage.senderId?.toString() ?? null,
                type: c.lastMessage.type,
                preview: c.lastMessage.preview,
                createdAt: c.lastMessage.createdAt.toISOString(),
                deleted: c.lastMessage.deleted,
              }
            : null,
        lastSeq: Math.min(c.lastSeq, upper),
        lastActivityAt: c.lastActivityAt.toISOString(),
        unreadCount: Math.max(0, upper - readFloor),
        myLastReadSeq: me.lastReadSeq,
        myLastDeliveredSeq: me.lastDeliveredSeq,
        readUpTo: cursor?.read ?? 0,
        deliveredUpTo: cursor?.delivered ?? 0,
        historyFromSeq: me.historyFromSeq,
        membership: me.status,
        mutedUntil: iso(me.mutedUntil),
        blocked: peerId ? blockedPeers.has(peerId) : false,
        createdAt: c.createdAt.toISOString(),
      };
      return [dto];
    });
  },
};
