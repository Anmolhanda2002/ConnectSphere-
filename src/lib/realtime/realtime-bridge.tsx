"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { callEvents } from "@/lib/calls/call-manager";
import { playMessageSound } from "@/lib/calls/ringtone";
import {
  ackAllDelivered,
  ackDelivered,
  applySent,
  catchUpLoadedConversations,
  emit,
  flushOutbox,
  loadConversations,
  markRead,
  persistOutbox,
  previewText,
  refreshConversation,
  restoreOutbox,
} from "@/lib/chat/actions";
import { useSocket } from "@/lib/socket/socket-provider";
import { settingsQueryKey } from "@/hooks/use-me";
import { useChatStore } from "@/stores/chat-store";
import { useConnectionState } from "@/stores/connection-store";
import type { ConversationDTO, MessageDTO, UserSettingsDTO } from "@/types/chat";

const store = () => useChatStore.getState();
const TYPING_TTL_MS = 6_000;

function isVisible(conversationId: string): boolean {
  return store().activeConversationId === conversationId && document.visibilityState === "visible";
}

/** Peers whose presence the UI shows: private-chat partners. */
function presenceTargets(): string[] {
  return Array.from(
    new Set(Object.values(store().conversations).flatMap((c) => (c.peer && !c.peer.deleted ? [c.peer.id] : []))),
  ).slice(0, 200);
}

async function subscribePresence(userIds: string[]): Promise<void> {
  if (userIds.length === 0) return;
  const res = await emit("presence_subscribe", { userIds });
  if (res.ok) for (const p of res.data.presences) store().setPresence(p);
}

/**
 * Connects Socket.IO events to client state. Mounted once inside the
 * authenticated layout.
 *
 * On every (re)connection it re-synchronises from the REST API — the
 * conversation list (unread counts, receipts), messages missed in open
 * conversations, delivery acknowledgements and the outbox — instead of
 * relying on Socket.IO to replay anything.
 */
export function RealtimeBridge({ userId }: { userId: string }) {
  const socket = useSocket();
  const queryClient = useQueryClient();
  const router = useRouter();
  const status = useConnectionState((s) => s.status);
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useEffect(() => {
    store().setMe(userId);
    restoreOutbox(userId);
    const unsubscribe = useChatStore.subscribe((state, prev) => {
      if (state.pending !== prev.pending) persistOutbox(userId, state.pending);
    });
    const typingSweep = setInterval(() => store().pruneTyping(), 1_000);
    return () => {
      unsubscribe();
      clearInterval(typingSweep);
      store().reset();
    };
  }, [userId]);

  // Full resync after each successful connection.
  useEffect(() => {
    if (status !== "connected") return;
    let cancelled = false;
    void (async () => {
      try {
        await loadConversations();
        if (cancelled) return;
        ackAllDelivered();
        await Promise.all([catchUpLoadedConversations(), subscribePresence(presenceTargets())]);
        await flushOutbox();
        const active = store().activeConversationId;
        const conversation = active ? store().conversations[active] : undefined;
        if (conversation && isVisible(conversation.id)) markRead(conversation.id, conversation.lastSeq);
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      } catch {
        // Transient failure: the next reconnect retries.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, queryClient]);

  useEffect(() => {
    if (!socket) return;

    const notify = (message: MessageDTO) => {
      const conversation = store().conversations[message.conversationId];
      if (!conversation || message.senderId === userId || message.type === "system") return;
      if (conversation.mutedUntil && new Date(conversation.mutedUntil) > new Date()) return;
      if (isVisible(message.conversationId)) return;
      const settings = queryClient.getQueryData<UserSettingsDTO>(settingsQueryKey);
      const prefs = settings?.notifications;
      if (prefs && !(conversation.type === "group" ? prefs.groups : prefs.messages)) return;
      const title = conversation.type === "group" ? conversation.title : (conversation.peer?.name ?? "New message");
      const body = prefs?.previews === false ? "New message" : previewText(message);
      if (prefs?.sounds !== false) playMessageSound();
      if (document.visibilityState === "hidden" && "Notification" in window && Notification.permission === "granted") {
        const n = new Notification(title, { body, tag: message.conversationId });
        n.onclick = () => {
          window.focus();
          routerRef.current.push(`/chat/${message.conversationId}`);
        };
      } else {
        toast(title, {
          description: body,
          action: { label: "Open", onClick: () => routerRef.current.push(`/chat/${message.conversationId}`) },
        });
      }
    };

    const onMessageNew = async ({ message }: { message: MessageDTO }) => {
      if (message.senderId === userId && message.clientMessageId) {
        applySent(message);
        return;
      }
      let conversation: ConversationDTO | undefined = store().conversations[message.conversationId];
      if (!conversation) {
        conversation = (await refreshConversation(message.conversationId)) ?? undefined;
        if (!conversation) return;
        if (conversation.peer) void subscribePresence([conversation.peer.id]);
      }
      store().upsertMessage(message);
      // The sender stopped typing once the message arrives.
      if (message.senderId) store().setTyping(message.conversationId, message.senderId, null);
      const visible = isVisible(message.conversationId);
      const fromMe = message.senderId === userId;
      store().patchConversation(message.conversationId, {
        lastSeq: Math.max(conversation.lastSeq, message.seq),
        lastActivityAt: message.createdAt,
        lastMessage: {
          messageId: message.id,
          seq: message.seq,
          senderId: message.senderId,
          type: message.type,
          preview: message.type === "system" ? message.text : previewText(message),
          createdAt: message.createdAt,
          deleted: false,
        },
        unreadCount: fromMe || visible ? conversation.unreadCount : conversation.unreadCount + 1,
      });
      ackDelivered(message.conversationId, message.seq);
      if (visible) markRead(message.conversationId, message.seq);
      notify(message);
    };

    const onEdited = ({ message }: { message: MessageDTO }) => {
      store().patchMessage(message.conversationId, message.id, { text: message.text, editedAt: message.editedAt });
      const c = store().conversations[message.conversationId];
      if (c?.lastMessage?.messageId === message.id) {
        store().patchConversation(c.id, { lastMessage: { ...c.lastMessage, preview: previewText(message) } });
      }
    };

    const onDeleted = ({ conversationId, messageId, scope }: { conversationId: string; messageId: string; scope: "me" | "everyone" }) => {
      if (scope === "me") store().removeMessage(conversationId, messageId);
      else
        store().patchMessage(conversationId, messageId, {
          deletedAt: new Date().toISOString(),
          text: "",
          attachments: [],
          location: null,
          contact: null,
          reactions: [],
          pinnedAt: null,
        });
      const c = store().conversations[conversationId];
      if (c?.lastMessage?.messageId === messageId && scope === "everyone") {
        store().patchConversation(conversationId, { lastMessage: { ...c.lastMessage, deleted: true, preview: "" } });
      }
      void queryClient.invalidateQueries({ queryKey: ["pinned", conversationId] });
    };

    const onReceipt = (p: { conversationId: string; userId: string; lastReadSeq: number; lastDeliveredSeq: number; readUpTo: number; deliveredUpTo: number }) => {
      const c = store().conversations[p.conversationId];
      if (!c) return;
      const patch: Partial<typeof c> = { readUpTo: p.readUpTo, deliveredUpTo: p.deliveredUpTo };
      if (p.userId === userId) {
        patch.myLastReadSeq = Math.max(c.myLastReadSeq, p.lastReadSeq);
        patch.myLastDeliveredSeq = Math.max(c.myLastDeliveredSeq, p.lastDeliveredSeq);
        patch.unreadCount = Math.max(0, c.lastSeq - Math.max(p.lastReadSeq, c.historyFromSeq));
      }
      store().patchConversation(p.conversationId, patch);
      void queryClient.invalidateQueries({ queryKey: ["conversation-detail", p.conversationId] });
    };

    const refresh = ({ conversationId }: { conversationId: string }) => {
      void refreshConversation(conversationId);
      void queryClient.invalidateQueries({ queryKey: ["conversation-detail", conversationId] });
    };

    socket.on("message_new", onMessageNew);
    socket.on("message_edited", onEdited);
    socket.on("message_deleted", onDeleted);
    socket.on("message_reaction_updated", (p) =>
      store().setReactions(p.conversationId, p.messageId, p.reactions, p.userId === userId ? p.emoji : undefined),
    );
    socket.on("message_pinned", (p) => {
      store().patchMessage(p.conversationId, p.messageId, { pinnedAt: p.pinned ? new Date().toISOString() : null });
      void queryClient.invalidateQueries({ queryKey: ["pinned", p.conversationId] });
    });
    socket.on("message_starred", (p) => {
      store().patchMessage(p.conversationId, p.messageId, { starred: p.starred });
      void queryClient.invalidateQueries({ queryKey: ["starred"] });
    });
    socket.on("message_delivered", onReceipt);
    socket.on("conversation_read", onReceipt);
    socket.on("user_typing", (p) =>
      store().setTyping(p.conversationId, p.userId, p.isTyping ? { kind: p.kind, expiresAt: Date.now() + TYPING_TTL_MS } : null),
    );
    socket.on("presence_update", (p) => store().setPresence(p));
    socket.on("presence_invalidate", ({ userId: target }) => void subscribePresence([target]));
    socket.on("conversation_created", ({ conversation }) => {
      store().upsertConversation(conversation);
      if (conversation.peer) void subscribePresence([conversation.peer.id]);
    });
    socket.on("conversation_updated", refresh);
    socket.on("group_updated", refresh);
    socket.on("group_member_added", refresh);
    socket.on("group_member_left", refresh);
    socket.on("group_role_updated", refresh);
    socket.on("group_member_removed", (p) => {
      refresh(p);
      if (p.userId === userId) toast.info(`You were removed from ${store().conversations[p.conversationId]?.title ?? "a group"}`);
    });
    socket.on("conversation_deleted", ({ conversationId }) => store().removeConversation(conversationId));
    socket.on("notification_new", ({ notification }) => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
      if (notification.type === "missed_call" || notification.type === "group_invitation" || notification.type === "group_announcement") {
        toast(notification.text);
      }
      if (notification.type === "missed_call") void queryClient.invalidateQueries({ queryKey: ["calls"] });
    });
    socket.on("notification_count_update", ({ unreadCount }) => store().setNotificationsUnread(unreadCount));

    socket.on("call_incoming", (p) => callEvents.incoming(p));
    socket.on("call_accepted", (p) => void callEvents.accepted(p));
    socket.on("call_offer", (p) => void callEvents.offer(p));
    socket.on("call_answer", (p) => void callEvents.answer(p));
    socket.on("call_ice_candidate", (p) => void callEvents.candidate(p));
    socket.on("call_state", (p) => callEvents.state(p));
    socket.on("call_rejected", (p) => callEvents.rejected(p));
    socket.on("call_busy", (p) => callEvents.busy(p));
    socket.on("call_ended", (p) => {
      callEvents.ended(p);
      void queryClient.invalidateQueries({ queryKey: ["calls"] });
    });
    socket.on("call_answered_elsewhere", (p) => callEvents.answeredElsewhere(p));

    return () => {
      for (const event of [
        "message_new",
        "message_edited",
        "message_deleted",
        "message_reaction_updated",
        "message_pinned",
        "message_starred",
        "message_delivered",
        "conversation_read",
        "user_typing",
        "presence_update",
        "presence_invalidate",
        "conversation_created",
        "conversation_updated",
        "group_updated",
        "group_member_added",
        "group_member_left",
        "group_role_updated",
        "group_member_removed",
        "conversation_deleted",
        "notification_new",
        "notification_count_update",
        "call_incoming",
        "call_accepted",
        "call_offer",
        "call_answer",
        "call_ice_candidate",
        "call_state",
        "call_rejected",
        "call_busy",
        "call_ended",
        "call_answered_elsewhere",
      ] as const) {
        socket.off(event);
      }
    };
  }, [socket, userId, queryClient]);

  return null;
}
