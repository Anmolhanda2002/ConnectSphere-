import { api, newId } from "@/lib/api-client";
import { emitWithAck } from "@/lib/socket/socket-ack";
import { getBrowserSocket } from "@/lib/socket/socket-client";
import { useChatStore, type PendingMessage } from "@/stores/chat-store";
import type { AttachmentDTO, ConversationDTO, MessageDTO, Paginated } from "@/types/chat";
import type { AckResponse, ClientEventName, ClientEventPayload, ClientEventResponse, MessageSendPayload } from "@/types/socket";

const store = () => useChatStore.getState();

/** Emits through the tab's socket; resolves to the standard ack envelope. */
export function emit<E extends ClientEventName>(
  event: E,
  payload: ClientEventPayload<E>,
  timeoutMs?: number,
): Promise<AckResponse<ClientEventResponse<E>>> {
  return emitWithAck(getBrowserSocket(), event, payload, timeoutMs);
}

/** Like emit, but throws an Error with the server's message on failure. */
export async function emitOrThrow<E extends ClientEventName>(event: E, payload: ClientEventPayload<E>, timeoutMs?: number) {
  const res = await emit(event, payload, timeoutMs);
  if (!res.ok) throw new Error(res.error.message);
  return res.data;
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

export async function loadConversations(): Promise<ConversationDTO[]> {
  const items: ConversationDTO[] = [];
  let cursor: string | null = null;
  // Up to 300 conversations eagerly; enough for the sidebar and presence.
  for (let page = 0; page < 3; page++) {
    const res: Paginated<ConversationDTO> = await api.get(`/api/conversations?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    items.push(...res.items);
    cursor = res.nextCursor;
    if (!cursor) break;
  }
  store().setConversations(items);
  return items;
}

export async function refreshConversation(conversationId: string): Promise<ConversationDTO | null> {
  try {
    const { conversation } = await api.get<{ conversation: ConversationDTO }>(`/api/conversations/${conversationId}`);
    const { members: _members, ...summary } = conversation as ConversationDTO & { members?: unknown };
    store().upsertConversation(summary);
    return summary;
  } catch {
    store().removeConversation(conversationId);
    return null;
  }
}

interface HistoryPage {
  messages: MessageDTO[];
  hasMoreBefore: boolean;
  hasMoreAfter: boolean;
}

export async function loadLatestMessages(conversationId: string): Promise<void> {
  const page = await api.get<HistoryPage>(`/api/conversations/${conversationId}/messages?limit=40`);
  store().setMessages(conversationId, page.messages, { hasMoreBefore: page.hasMoreBefore, hasMoreAfter: false });
}

export async function loadOlderMessages(conversationId: string): Promise<number> {
  const list = store().messages[conversationId];
  const oldest = list?.items[0];
  if (!list || !oldest || !list.hasMoreBefore) return 0;
  const page = await api.get<HistoryPage>(`/api/conversations/${conversationId}/messages?limit=40&before=${oldest.seq}`);
  store().prependMessages(conversationId, page.messages, page.hasMoreBefore);
  return page.messages.length;
}

/** Loads a window around a message (jump to search result / quoted message). */
export async function loadAround(conversationId: string, seq: number): Promise<void> {
  const list = store().messages[conversationId];
  if (list?.items.some((m) => m.seq === seq)) return;
  const page = await api.get<HistoryPage>(`/api/conversations/${conversationId}/messages?limit=60&around=${seq}`);
  store().setMessages(conversationId, page.messages, { hasMoreBefore: page.hasMoreBefore, hasMoreAfter: page.hasMoreAfter });
}

export async function loadNewerMessages(conversationId: string): Promise<void> {
  const list = store().messages[conversationId];
  const newest = list?.items.at(-1);
  if (!list || !newest) return;
  const page = await api.get<HistoryPage>(`/api/conversations/${conversationId}/messages?limit=100&after=${newest.seq}`);
  store().appendMessages(conversationId, page.messages, page.hasMoreAfter);
}

/**
 * After a reconnect: fetch everything newer than what each loaded
 * conversation already shows. MongoDB is the source of truth, so nothing
 * that happened while offline is lost.
 */
export async function catchUpLoadedConversations(): Promise<void> {
  const { messages } = store();
  await Promise.all(
    Object.entries(messages).map(async ([conversationId, list]) => {
      if (!list.loaded) return;
      if (list.hasMoreAfter) return; // viewing an older window; user will page forward
      try {
        let more = true;
        while (more) {
          const newest = store().messages[conversationId]?.items.at(-1)?.seq ?? 0;
          const page = await api.get<HistoryPage>(`/api/conversations/${conversationId}/messages?limit=100&after=${newest}`);
          store().appendMessages(conversationId, page.messages);
          more = page.hasMoreAfter && page.messages.length > 0;
        }
      } catch {
        // Conversation no longer accessible; the list refresh handles removal.
      }
    }),
  );
}

// ---------------------------------------------------------------------------
// Receipts (batched)
// ---------------------------------------------------------------------------

const deliveredQueue = new Map<string, number>();
let deliveredTimer: ReturnType<typeof setTimeout> | null = null;

/** Queues a delivery acknowledgement; flushed in one batch shortly after. */
export function ackDelivered(conversationId: string, seq: number): void {
  const conversation = store().conversations[conversationId];
  if (conversation && conversation.myLastDeliveredSeq >= seq) return;
  deliveredQueue.set(conversationId, Math.max(deliveredQueue.get(conversationId) ?? 0, seq));
  deliveredTimer ??= setTimeout(flushDelivered, 300);
}

function flushDelivered(): void {
  deliveredTimer = null;
  const items = Array.from(deliveredQueue, ([conversationId, seq]) => ({ conversationId, seq }));
  deliveredQueue.clear();
  if (items.length === 0) return;
  for (const item of items) store().patchConversation(item.conversationId, { myLastDeliveredSeq: item.seq });
  for (let i = 0; i < items.length; i += 200) void emit("message_delivered", { items: items.slice(i, i + 200) });
}

/** Acknowledges delivery of everything the conversation list shows as newer. */
export function ackAllDelivered(): void {
  for (const c of Object.values(store().conversations)) {
    if (c.membership === "active" && c.lastSeq > c.myLastDeliveredSeq) ackDelivered(c.id, c.lastSeq);
  }
}

const readSent = new Map<string, number>();

export function markRead(conversationId: string, seq: number): void {
  const conversation = store().conversations[conversationId];
  if (!conversation || conversation.membership !== "active") return;
  if (seq <= Math.max(conversation.myLastReadSeq, readSent.get(conversationId) ?? 0)) return;
  readSent.set(conversationId, seq);
  store().patchConversation(conversationId, {
    myLastReadSeq: seq,
    myLastDeliveredSeq: Math.max(seq, conversation.myLastDeliveredSeq),
    unreadCount: Math.max(0, conversation.lastSeq - seq),
  });
  void emit("message_read", { conversationId, seq });
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

export interface SendInput extends Omit<MessageSendPayload, "clientMessageId" | "conversationId"> {
  /** Uploaded attachments (for the optimistic preview). */
  attachments?: AttachmentDTO[];
}

function buildPreview(conversationId: string, clientMessageId: string, input: SendInput, replyTo: MessageDTO | null): MessageDTO {
  return {
    id: `pending:${clientMessageId}`,
    conversationId,
    seq: Number.MAX_SAFE_INTEGER,
    senderId: store().meId,
    clientMessageId,
    type: input.type,
    text: input.text ?? "",
    attachments: input.attachments ?? [],
    location: input.location ? { ...input.location, name: input.location.name ?? "" } : null,
    contact: input.contact ? { userId: input.contact.userId ?? null, name: input.contact.name, phone: input.contact.phone ?? null } : null,
    system: null,
    replyTo: replyTo
      ? { messageId: replyTo.id, seq: replyTo.seq, senderId: replyTo.senderId, type: replyTo.type, preview: replyTo.text.slice(0, 140), deleted: false }
      : null,
    forwarded: false,
    reactions: [],
    myReaction: null,
    starred: false,
    announcement: !!input.announcement,
    editedAt: null,
    deletedAt: null,
    pinnedAt: null,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Optimistically shows the message as "sending", then emits message_send
 * with a client-generated id. The server persists before acknowledging;
 * on success the pending entry is replaced by the stored message. Retries
 * reuse the same id, so they can never create a duplicate.
 */
export async function sendMessage(conversationId: string, input: SendInput): Promise<void> {
  const clientMessageId = newId().replace(/-/g, "");
  const replyTo = store().replyTo[conversationId] ?? null;
  const { attachments, ...rest } = input;
  const payload: MessageSendPayload = {
    ...rest,
    clientMessageId,
    conversationId,
    ...(attachments?.length ? { attachmentIds: attachments.map((a) => a.id) } : {}),
    ...(replyTo ? { replyToId: replyTo.id } : {}),
  };
  store().addPending({
    clientMessageId,
    conversationId,
    payload,
    status: "sending",
    retryable: true,
    createdAt: new Date().toISOString(),
    preview: buildPreview(conversationId, clientMessageId, input, replyTo),
  });
  store().setReplyTo(conversationId, null);
  await deliverPending(clientMessageId);
}

export async function deliverPending(clientMessageId: string): Promise<void> {
  const pending = store().pending[clientMessageId];
  if (!pending) return;
  store().updatePending(clientMessageId, { status: "sending", error: undefined });
  const socket = getBrowserSocket();
  if (!socket.connected) {
    // Stays "sending"; flushed automatically when the connection returns.
    return;
  }
  const res = await emit("message_send", pending.payload, 15_000);
  if (res.ok) {
    applySent(res.data.message);
    return;
  }
  const retryable = res.error.code === "TIMEOUT" || res.error.code === "INTERNAL_ERROR" || res.error.code === "RATE_LIMITED";
  store().updatePending(clientMessageId, { status: "failed", error: res.error.message, retryable });
}

export function applySent(message: MessageDTO): void {
  if (message.clientMessageId) store().removePending(message.clientMessageId);
  store().upsertMessage(message);
  const c = store().conversations[message.conversationId];
  if (c && message.seq >= c.lastSeq) {
    store().patchConversation(message.conversationId, {
      lastSeq: message.seq,
      lastActivityAt: message.createdAt,
      myLastReadSeq: Math.max(c.myLastReadSeq, message.seq),
      myLastDeliveredSeq: Math.max(c.myLastDeliveredSeq, message.seq),
      lastMessage: {
        messageId: message.id,
        seq: message.seq,
        senderId: message.senderId,
        type: message.type,
        preview: previewText(message),
        createdAt: message.createdAt,
        deleted: false,
      },
    });
  }
}

/** Re-sends everything still pending (called after reconnecting). */
export async function flushOutbox(): Promise<void> {
  const pending = Object.values(store().pending)
    .filter((p) => p.status === "sending" || (p.status === "failed" && p.retryable))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const p of pending) await deliverPending(p.clientMessageId);
}

export function discardPending(clientMessageId: string): void {
  store().removePending(clientMessageId);
}

const OUTBOX_KEY = (userId: string) => `cs-outbox:${userId}`;

/** Persists unsent messages so they survive a reload (best effort). */
export function persistOutbox(userId: string, pending: Record<string, PendingMessage>): void {
  try {
    const keep = Object.values(pending).filter((p) => p.retryable);
    if (keep.length) localStorage.setItem(OUTBOX_KEY(userId), JSON.stringify(keep));
    else localStorage.removeItem(OUTBOX_KEY(userId));
  } catch {
    // Storage unavailable — pending messages live in memory only.
  }
}

export function restoreOutbox(userId: string): void {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY(userId));
    if (!raw) return;
    for (const p of JSON.parse(raw) as PendingMessage[]) {
      if (!store().pending[p.clientMessageId]) store().addPending({ ...p, status: "sending" });
    }
  } catch {
    // Ignore corrupt or unavailable storage.
  }
}

export function previewText(m: Pick<MessageDTO, "type" | "text" | "attachments" | "contact" | "deletedAt">): string {
  if (m.deletedAt) return "Message deleted";
  const labels: Record<string, string> = {
    image: "📷 Photo",
    video: "🎬 Video",
    audio: "🎵 Audio",
    voice: "🎤 Voice message",
    document: `📄 ${m.attachments[0]?.fileName ?? "Document"}`,
    location: "📍 Location",
    contact: `👤 ${m.contact?.name ?? "Contact"}`,
  };
  const label = labels[m.type];
  if (!label) return m.text.slice(0, 140);
  return m.text ? `${label} · ${m.text}`.slice(0, 140) : label;
}
