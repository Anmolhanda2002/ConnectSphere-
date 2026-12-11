"use client";

import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";
import { useChat } from "@/components/chat/chat-context";
import { loadAround, loadNewerMessages, loadOlderMessages, markRead } from "@/lib/chat/actions";
import { formatDateSeparator, sameDay } from "@/lib/format";
import { useChatStore } from "@/stores/chat-store";
import type { MessageDTO } from "@/types/chat";
import { MessageBubble, SystemMessage } from "./message-bubble";
import { deliveryState } from "./message-status";

/** Virtuoso needs a large base index so we can prepend older pages. */
const START_INDEX = 1_000_000;

type Row =
  | { kind: "message"; key: string; message: MessageDTO; first: boolean; dateLabel: string | null; unreadDivider: boolean }
  | { kind: "pending"; key: string; message: MessageDTO; first: boolean; dateLabel: string | null };

const EMPTY: MessageDTO[] = [];

export function MessageList({ conversationId }: { conversationId: string }) {
  const { conversation, meId } = useChat();
  const list = useChatStore((s) => s.messages[conversationId]);
  const pendingMap = useChatStore((s) => s.pending);
  const virtuoso = useRef<VirtuosoHandle>(null);
  const [firstItemIndex, setFirstItemIndex] = useState(START_INDEX);
  const [atBottom, setAtBottom] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [highlightSeq, setHighlightSeq] = useState<number | null>(null);
  // Where "unread" started when the conversation was opened.
  const [unreadFrom] = useState(() => (conversation.unreadCount > 0 ? conversation.myLastReadSeq + 1 : null));
  const prevFirstId = useRef<string | null>(null);
  const prevLength = useRef(0);

  const items = list?.items ?? EMPTY;
  const pending = useMemo(
    () =>
      Object.values(pendingMap)
        .filter((p) => p.conversationId === conversationId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [pendingMap, conversationId],
  );

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    let prev: MessageDTO | null = null;
    let dividerPlaced = false;
    for (const m of items) {
      const dateLabel = !prev || !sameDay(prev.createdAt, m.createdAt) ? formatDateSeparator(m.createdAt) : null;
      const unreadDivider = !dividerPlaced && unreadFrom !== null && m.seq >= unreadFrom && m.senderId !== meId;
      if (unreadDivider) dividerPlaced = true;
      const first = !prev || prev.senderId !== m.senderId || prev.type === "system" || !!dateLabel || unreadDivider;
      out.push({ kind: "message", key: m.id, message: m, first, dateLabel, unreadDivider });
      prev = m;
    }
    for (const p of pending) {
      const m = p.preview;
      const dateLabel = !prev || !sameDay(prev.createdAt, m.createdAt) ? formatDateSeparator(m.createdAt) : null;
      out.push({ kind: "pending", key: m.id, message: m, first: !prev || prev.senderId !== m.senderId || !!dateLabel, dateLabel });
      prev = m;
    }
    return out;
  }, [items, pending, unreadFrom, meId]);

  // Keep scroll position stable when older messages are prepended.
  useEffect(() => {
    const firstId = items[0]?.id ?? null;
    if (prevFirstId.current && firstId && firstId !== prevFirstId.current) {
      const oldIndex = items.findIndex((m) => m.id === prevFirstId.current);
      if (oldIndex > 0) setFirstItemIndex((i) => i - oldIndex);
    }
    prevFirstId.current = firstId;
    prevLength.current = items.length;
  }, [items]);

  // Mark as read while the newest messages are visible.
  const lastSeq = items.at(-1)?.seq ?? 0;
  useEffect(() => {
    if (!atBottom || !lastSeq || list?.hasMoreAfter) return;
    const tryMark = () => document.visibilityState === "visible" && markRead(conversationId, lastSeq);
    tryMark();
    document.addEventListener("visibilitychange", tryMark);
    return () => document.removeEventListener("visibilitychange", tryMark);
  }, [atBottom, lastSeq, conversationId, list?.hasMoreAfter]);

  const scrollToSeq = useCallback(
    async (seq: number) => {
      let index = useChatStore.getState().messages[conversationId]?.items.findIndex((m) => m.seq === seq) ?? -1;
      if (index < 0) {
        await loadAround(conversationId, seq);
        setFirstItemIndex(START_INDEX);
        prevFirstId.current = null;
        index = useChatStore.getState().messages[conversationId]?.items.findIndex((m) => m.seq === seq) ?? -1;
      }
      if (index < 0) return;
      requestAnimationFrame(() => {
        virtuoso.current?.scrollToIndex({ index, align: "center", behavior: "smooth" });
        setHighlightSeq(seq);
        setTimeout(() => setHighlightSeq(null), 1_800);
      });
    },
    [conversationId],
  );

  // Jump requests (search results, reply quotes) arrive through the store.
  const listLoaded = !!list?.loaded;
  useEffect(() => {
    if (!listLoaded) return;
    const handle = (focus: { conversationId: string; seq: number } | null) => {
      if (focus?.conversationId === conversationId) void scrollToSeq(focus.seq);
    };
    // A jump requested before this list mounted (e.g. from global search).
    const initial = setTimeout(() => handle(useChatStore.getState().focusMessage), 0);
    const unsubscribe = useChatStore.subscribe((state, prev) => {
      if (state.focusMessage !== prev.focusMessage) handle(state.focusMessage);
    });
    return () => {
      clearTimeout(initial);
      unsubscribe();
    };
  }, [listLoaded, conversationId, scrollToSeq]);

  const scrollToBottom = async () => {
    if (list?.hasMoreAfter) {
      // Viewing an older window: reload the latest page.
      const { loadLatestMessages } = await import("@/lib/chat/actions");
      await loadLatestMessages(conversationId);
      setFirstItemIndex(START_INDEX);
      prevFirstId.current = null;
    }
    virtuoso.current?.scrollToIndex({ index: "LAST", behavior: "smooth" });
  };

  const startReached = async () => {
    if (loadingOlder || !list?.hasMoreBefore) return;
    setLoadingOlder(true);
    try {
      await loadOlderMessages(conversationId);
    } finally {
      setLoadingOlder(false);
    }
  };

  if (!list?.loaded) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const initialIndex = (() => {
    if (unreadFrom === null) return rows.length - 1;
    const idx = rows.findIndex((r) => r.kind === "message" && r.unreadDivider);
    return idx >= 0 ? idx : rows.length - 1;
  })();

  return (
    <div className="relative min-h-0 flex-1">
      <Virtuoso
        ref={virtuoso}
        className="h-full overscroll-contain"
        data={rows}
        firstItemIndex={firstItemIndex}
        initialTopMostItemIndex={{ index: Math.max(0, initialIndex), align: unreadFrom !== null ? "start" : "end" }}
        computeItemKey={(_, row) => row.key}
        followOutput={(bottom) => (bottom ? "smooth" : false)}
        atBottomThreshold={80}
        atBottomStateChange={setAtBottom}
        startReached={() => void startReached()}
        endReached={() => list.hasMoreAfter && void loadNewerMessages(conversationId)}
        increaseViewportBy={{ top: 600, bottom: 400 }}
        components={{
          Header: () =>
            list.hasMoreBefore ? (
              <div className="flex justify-center py-4">{loadingOlder && <Loader2 className="size-5 animate-spin text-muted-foreground" />}</div>
            ) : (
              <div className="flex justify-center px-6 pt-6 pb-2">
                <p className="max-w-sm rounded-lg bg-surface/80 px-3 py-1.5 text-center text-xs text-muted-foreground shadow-soft">
                  Messages are encrypted in transit and stored securely. This chat is not end-to-end encrypted.
                </p>
              </div>
            ),
          Footer: () => <div className="h-4" />,
        }}
        itemContent={(_, row) => {
          const m = row.message;
          return (
            <div className={row.message.reactions.length ? "pb-3" : undefined}>
              {row.dateLabel && (
                <div className="sticky top-2 z-10 my-3 flex justify-center">
                  <span className="rounded-full bg-surface/95 px-3 py-1 text-xs font-medium text-muted-foreground shadow-soft backdrop-blur">
                    {row.dateLabel}
                  </span>
                </div>
              )}
              {row.kind === "message" && row.unreadDivider && (
                <div className="my-3 flex items-center gap-3 px-6" role="separator">
                  <span className="h-px flex-1 bg-primary/30" />
                  <span className="text-xs font-medium text-primary">Unread messages</span>
                  <span className="h-px flex-1 bg-primary/30" />
                </div>
              )}
              {m.type === "system" ? (
                <SystemMessage message={m} />
              ) : row.kind === "pending" ? (
                <PendingBubble message={m} first={row.first} />
              ) : (
                <MessageBubble
                  message={m}
                  first={row.first}
                  highlighted={highlightSeq === m.seq}
                  status={m.senderId === meId ? deliveryState(m.seq, conversation.deliveredUpTo, conversation.readUpTo) : undefined}
                />
              )}
            </div>
          );
        }}
      />

      <AnimatePresence>
        {(!atBottom || list.hasMoreAfter) && (
          <motion.button
            type="button"
            initial={{ opacity: 0, scale: 0.8, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.8, y: 8 }}
            onClick={() => void scrollToBottom()}
            className="absolute right-5 bottom-4 flex size-11 items-center justify-center rounded-full border bg-surface text-foreground shadow-raised hover:bg-accent"
            aria-label="Scroll to latest messages"
          >
            <ArrowDown className="size-5" />
            {conversation.unreadCount > 0 && (
              <span className="absolute -top-1.5 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold text-primary-foreground">
                {conversation.unreadCount}
              </span>
            )}
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

function PendingBubble({ message, first }: { message: MessageDTO; first: boolean }) {
  const pending = useChatStore((s) => (message.clientMessageId ? s.pending[message.clientMessageId] : undefined));
  if (!pending) return null;
  return (
    <MessageBubble
      message={message}
      first={first}
      pending={{ failed: pending.status === "failed", error: pending.error, retryable: pending.retryable }}
    />
  );
}
