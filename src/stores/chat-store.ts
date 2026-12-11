import { create } from "zustand";
import type { ConversationDTO, MessageDTO, PresenceDTO, ReactionSummary } from "@/types/chat";
import type { MessageSendPayload } from "@/types/socket";

export interface ConversationMessages {
  items: MessageDTO[];
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
  loaded: boolean;
}

export type PendingStatus = "sending" | "failed";

/** A message the user sent that the server hasn't acknowledged yet (optimistic UI). */
export interface PendingMessage {
  clientMessageId: string;
  conversationId: string;
  payload: MessageSendPayload;
  status: PendingStatus;
  error?: string;
  /** Errors like FORBIDDEN won't succeed on retry; TIMEOUT/offline will. */
  retryable: boolean;
  createdAt: string;
  /** Local rendering of the message (attachments already uploaded). */
  preview: MessageDTO;
}

export interface TypingEntry {
  kind: "text" | "audio";
  expiresAt: number;
}

interface ChatState {
  meId: string | null;
  conversations: Record<string, ConversationDTO>;
  conversationsLoaded: boolean;
  messages: Record<string, ConversationMessages>;
  pending: Record<string, PendingMessage>;
  typing: Record<string, Record<string, TypingEntry>>;
  presence: Record<string, PresenceDTO>;
  activeConversationId: string | null;
  replyTo: Record<string, MessageDTO | null>;
  editing: Record<string, MessageDTO | null>;
  drafts: Record<string, string>;
  /** Message to scroll to and highlight (search results, reply quotes). */
  focusMessage: { conversationId: string; seq: number; nonce: number } | null;
  notificationsUnread: number;

  setMe: (id: string | null) => void;
  setConversations: (list: ConversationDTO[]) => void;
  upsertConversation: (c: ConversationDTO) => void;
  patchConversation: (id: string, patch: Partial<ConversationDTO>) => void;
  removeConversation: (id: string) => void;
  setActive: (id: string | null) => void;

  setMessages: (conversationId: string, items: MessageDTO[], flags: { hasMoreBefore: boolean; hasMoreAfter: boolean }) => void;
  prependMessages: (conversationId: string, items: MessageDTO[], hasMoreBefore: boolean) => void;
  appendMessages: (conversationId: string, items: MessageDTO[], hasMoreAfter?: boolean) => void;
  upsertMessage: (message: MessageDTO) => void;
  patchMessage: (conversationId: string, messageId: string, patch: Partial<MessageDTO>) => void;
  removeMessage: (conversationId: string, messageId: string) => void;
  setReactions: (conversationId: string, messageId: string, reactions: ReactionSummary[], myReaction?: string | null) => void;

  addPending: (p: PendingMessage) => void;
  updatePending: (clientMessageId: string, patch: Partial<PendingMessage>) => void;
  removePending: (clientMessageId: string) => void;

  setTyping: (conversationId: string, userId: string, entry: TypingEntry | null) => void;
  pruneTyping: () => void;
  setPresence: (p: PresenceDTO) => void;

  setReplyTo: (conversationId: string, m: MessageDTO | null) => void;
  setEditing: (conversationId: string, m: MessageDTO | null) => void;
  setDraft: (conversationId: string, text: string) => void;
  focus: (conversationId: string, seq: number) => void;
  setNotificationsUnread: (n: number) => void;
  reset: () => void;
}

function mergeSorted(existing: MessageDTO[], incoming: MessageDTO[]): MessageDTO[] {
  const byId = new Map(existing.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, { ...byId.get(m.id), ...m });
  return Array.from(byId.values()).sort((a, b) => a.seq - b.seq);
}

const emptyList = (): ConversationMessages => ({ items: [], hasMoreBefore: true, hasMoreAfter: false, loaded: false });

const initial = {
  meId: null,
  conversations: {},
  conversationsLoaded: false,
  messages: {},
  pending: {},
  typing: {},
  presence: {},
  activeConversationId: null,
  replyTo: {},
  editing: {},
  drafts: {},
  focusMessage: null,
  notificationsUnread: 0,
};

/**
 * Client chat state. MongoDB (via the REST API) is the source of truth; this
 * store holds what has been loaded plus live updates from Socket.IO, and is
 * re-synchronised after every reconnect.
 */
export const useChatStore = create<ChatState>()((set) => ({
  ...initial,

  setMe: (meId) => set({ meId }),
  setConversations: (list) =>
    set({ conversations: Object.fromEntries(list.map((c) => [c.id, c])), conversationsLoaded: true }),
  upsertConversation: (c) => set((s) => ({ conversations: { ...s.conversations, [c.id]: c } })),
  patchConversation: (id, patch) =>
    set((s) => {
      const current = s.conversations[id];
      return current ? { conversations: { ...s.conversations, [id]: { ...current, ...patch } } } : {};
    }),
  removeConversation: (id) =>
    set((s) => {
      const { [id]: _removed, ...rest } = s.conversations;
      return { conversations: rest };
    }),
  setActive: (activeConversationId) => set({ activeConversationId }),

  setMessages: (conversationId, items, flags) =>
    set((s) => ({ messages: { ...s.messages, [conversationId]: { items: mergeSorted([], items), ...flags, loaded: true } } })),
  prependMessages: (conversationId, items, hasMoreBefore) =>
    set((s) => {
      const list = s.messages[conversationId] ?? emptyList();
      return { messages: { ...s.messages, [conversationId]: { ...list, items: mergeSorted(list.items, items), hasMoreBefore } } };
    }),
  appendMessages: (conversationId, items, hasMoreAfter) =>
    set((s) => {
      const list = s.messages[conversationId];
      if (!list) return {};
      return {
        messages: {
          ...s.messages,
          [conversationId]: { ...list, items: mergeSorted(list.items, items), hasMoreAfter: hasMoreAfter ?? list.hasMoreAfter },
        },
      };
    }),
  upsertMessage: (message) =>
    set((s) => {
      const list = s.messages[message.conversationId];
      if (!list?.loaded) return {};
      return { messages: { ...s.messages, [message.conversationId]: { ...list, items: mergeSorted(list.items, [message]) } } };
    }),
  patchMessage: (conversationId, messageId, patch) =>
    set((s) => {
      const list = s.messages[conversationId];
      if (!list) return {};
      return {
        messages: {
          ...s.messages,
          [conversationId]: { ...list, items: list.items.map((m) => (m.id === messageId ? { ...m, ...patch } : m)) },
        },
      };
    }),
  removeMessage: (conversationId, messageId) =>
    set((s) => {
      const list = s.messages[conversationId];
      if (!list) return {};
      return { messages: { ...s.messages, [conversationId]: { ...list, items: list.items.filter((m) => m.id !== messageId) } } };
    }),
  setReactions: (conversationId, messageId, reactions, myReaction) =>
    set((s) => {
      const list = s.messages[conversationId];
      if (!list) return {};
      return {
        messages: {
          ...s.messages,
          [conversationId]: {
            ...list,
            items: list.items.map((m) =>
              m.id === messageId ? { ...m, reactions, ...(myReaction !== undefined ? { myReaction } : {}) } : m,
            ),
          },
        },
      };
    }),

  addPending: (p) => set((s) => ({ pending: { ...s.pending, [p.clientMessageId]: p } })),
  updatePending: (id, patch) =>
    set((s) => (s.pending[id] ? { pending: { ...s.pending, [id]: { ...s.pending[id]!, ...patch } } } : {})),
  removePending: (id) =>
    set((s) => {
      if (!s.pending[id]) return {};
      const { [id]: _removed, ...rest } = s.pending;
      return { pending: rest };
    }),

  setTyping: (conversationId, userId, entry) =>
    set((s) => {
      const current = { ...(s.typing[conversationId] ?? {}) };
      if (entry) current[userId] = entry;
      else delete current[userId];
      return { typing: { ...s.typing, [conversationId]: current } };
    }),
  pruneTyping: () =>
    set((s) => {
      const now = Date.now();
      let changed = false;
      const typing: ChatState["typing"] = {};
      for (const [cid, users] of Object.entries(s.typing)) {
        const kept = Object.fromEntries(Object.entries(users).filter(([, e]) => e.expiresAt > now));
        if (Object.keys(kept).length !== Object.keys(users).length) changed = true;
        typing[cid] = kept;
      }
      return changed ? { typing } : {};
    }),
  setPresence: (p) =>
    set((s) => ({ presence: { ...s.presence, [p.userId]: { ...s.presence[p.userId], ...p } } })),

  setReplyTo: (conversationId, m) =>
    set((s) => ({ replyTo: { ...s.replyTo, [conversationId]: m }, editing: { ...s.editing, [conversationId]: null } })),
  setEditing: (conversationId, m) =>
    set((s) => ({ editing: { ...s.editing, [conversationId]: m }, replyTo: { ...s.replyTo, [conversationId]: null } })),
  setDraft: (conversationId, text) => set((s) => ({ drafts: { ...s.drafts, [conversationId]: text } })),
  focus: (conversationId, seq) => set({ focusMessage: { conversationId, seq, nonce: Date.now() } }),
  setNotificationsUnread: (notificationsUnread) => set({ notificationsUnread }),
  reset: () => set(initial),
}));

/** Conversations ordered by latest activity (newest first). */
export function sortConversations(map: Record<string, ConversationDTO>): ConversationDTO[] {
  return Object.values(map).sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
}
