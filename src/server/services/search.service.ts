import type { Types } from "mongoose";
import { oid } from "@/server/dto";
import { ConversationMemberModel, type ConversationMemberDoc } from "@/server/models/conversation-member.model";
import { MessageModel, type MessageDoc } from "@/server/models/message.model";
import { conversationService } from "@/server/services/conversation.service";
import { messageService } from "@/server/services/message.service";
import { userService } from "@/server/services/user.service";
import type { ConversationDTO, MessageDTO, MessageType, UserSummary } from "@/types/chat";

export interface SearchQuery {
  q: string;
  scope: "all" | "messages" | "users" | "conversations";
  conversationId?: string;
  senderId?: string;
  type?: "media" | "files" | "audio" | "links" | MessageType;
  from?: Date;
  to?: Date;
  limit?: number;
}

export interface SearchResult {
  users: UserSummary[];
  conversations: ConversationDTO[];
  messages: MessageDTO[];
}

const TYPE_GROUPS: Record<string, MessageType[]> = {
  media: ["image", "video"],
  files: ["document"],
  audio: ["audio", "voice"],
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Search only ever looks inside conversations the user belongs to, and only
 * at the part of each conversation's history that member may see.
 */
export const searchService = {
  async search(userId: string, query: SearchQuery): Promise<SearchResult> {
    const q = query.q.trim();
    const limit = Math.min(query.limit ?? 30, 50);
    const wantsMessages = query.scope === "all" || query.scope === "messages";
    const [users, conversations, messages] = await Promise.all([
      (query.scope === "all" || query.scope === "users") && q.length >= 2 ? userService.search(userId, q, 10) : Promise.resolve([]),
      (query.scope === "all" || query.scope === "conversations") && q.length >= 1 ? this.conversations(userId, q) : Promise.resolve([]),
      wantsMessages ? this.messages(userId, query, limit) : Promise.resolve([]),
    ]);
    return { users, conversations, messages };
  },

  async conversations(userId: string, q: string): Promise<ConversationDTO[]> {
    const { items } = await conversationService.list(userId, { limit: 100 });
    const needle = q.toLowerCase();
    return items
      .filter((c) => c.title.toLowerCase().includes(needle) || c.peer?.username.includes(needle.replace(/^@/, "")))
      .slice(0, 10);
  },

  async messages(userId: string, query: SearchQuery, limit: number): Promise<MessageDTO[]> {
    const q = query.q.trim();
    const hasFilter = !!(query.type || query.senderId || query.from || query.to);
    if (q.length < 2 && !hasFilter) return [];

    const memberFilter: Record<string, unknown> = { userId: oid(userId) };
    if (query.conversationId) memberFilter.conversationId = oid(query.conversationId);
    const memberships = await ConversationMemberModel.find(memberFilter).lean<ConversationMemberDoc[]>();
    if (memberships.length === 0) return [];
    const ranges = new Map(memberships.map((m) => [m.conversationId.toString(), conversationService.visibleRange(m)]));

    const base: Record<string, unknown> = {
      conversationId: { $in: memberships.map((m) => m.conversationId as Types.ObjectId) },
      deletedAt: null,
      type: { $ne: "system" },
      hiddenFor: { $ne: oid(userId) },
    };
    if (query.senderId) base.senderId = oid(query.senderId);
    if (query.type === "links") base.text = /https?:\/\//i;
    else if (query.type) base.type = { $in: TYPE_GROUPS[query.type] ?? [query.type] };
    if (query.from || query.to) {
      base.createdAt = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lte: query.to } : {}) };
    }

    const visible = (m: MessageDoc) => {
      const range = ranges.get(m.conversationId.toString());
      return !!range && m.seq >= range.from && m.seq <= range.to;
    };

    const found = new Map<string, MessageDoc>();
    if (q.length >= 2) {
      // Whole-word matches through the text index first…
      const textHits = await MessageModel.find({ ...base, $text: { $search: q } }, { score: { $meta: "textScore" } })
        .sort({ score: { $meta: "textScore" }, createdAt: -1 })
        .limit(limit * 3)
        .maxTimeMS(3_000)
        .lean<MessageDoc[]>();
      for (const m of textHits) if (visible(m)) found.set(m._id.toString(), m);
      // …then partial-word matches, newest first.
      if (found.size < limit) {
        const partial = await MessageModel.find({ ...base, text: new RegExp(escapeRegex(q), "i") })
          .sort({ createdAt: -1 })
          .limit(limit * 3)
          .maxTimeMS(3_000)
          .lean<MessageDoc[]>();
        for (const m of partial) if (visible(m) && !found.has(m._id.toString())) found.set(m._id.toString(), m);
      }
    } else {
      const rows = await MessageModel.find(base).sort({ createdAt: -1 }).limit(limit * 3).maxTimeMS(3_000).lean<MessageDoc[]>();
      for (const m of rows) if (visible(m)) found.set(m._id.toString(), m);
    }
    return messageService.toDTOs(Array.from(found.values()).slice(0, limit), userId);
  },
};
