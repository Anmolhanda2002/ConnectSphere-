"use client";

import { BellOff, Megaphone } from "lucide-react";
import Link from "next/link";
import { memo } from "react";
import { UserAvatar } from "@/components/common/user-avatar";
import { deliveryState, MessageStatus } from "@/components/messages/message-status";
import { formatListTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import type { ConversationDTO } from "@/types/chat";

function TypingLine({ conversation }: { conversation: ConversationDTO }) {
  const typing = useChatStore((s) => s.typing[conversation.id]);
  const entries = Object.entries(typing ?? {});
  if (entries.length === 0) return null;
  const recording = entries.some(([, e]) => e.kind === "audio");
  return (
    <span className="truncate text-highlight">
      {conversation.type === "group" ? `${entries.length > 1 ? `${entries.length} people` : "Someone"} ` : ""}
      {recording ? "recording audio…" : "typing…"}
    </span>
  );
}

export const ConversationListItem = memo(function ConversationListItem({
  conversation,
  active,
  meId,
}: {
  conversation: ConversationDTO;
  active: boolean;
  meId: string;
}) {
  const online = useChatStore((s) => (conversation.peer ? s.presence[conversation.peer.id]?.online : null));
  const isTyping = useChatStore((s) => Object.keys(s.typing[conversation.id] ?? {}).length > 0);
  const last = conversation.lastMessage;
  const mine = last?.senderId === meId;
  const muted = !!conversation.mutedUntil && new Date(conversation.mutedUntil) > new Date();
  const unread = conversation.unreadCount;

  return (
    <Link
      href={`/chat/${conversation.id}`}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-accent/70",
        active && "bg-accent hover:bg-accent",
      )}
    >
      <UserAvatar
        id={conversation.peer?.id ?? conversation.id}
        name={conversation.title}
        src={conversation.avatarUrl}
        group={conversation.type === "group"}
        online={online}
        size="lg"
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate font-medium">{conversation.title}</span>
          {last && (
            <span className={cn("shrink-0 text-xs", unread && !muted ? "font-medium text-primary" : "text-muted-foreground")}>
              {formatListTime(last.createdAt)}
            </span>
          )}
        </span>
        <span className="mt-0.5 flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground">
            {isTyping ? (
              <TypingLine conversation={conversation} />
            ) : last ? (
              <>
                {mine && !last.deleted && (
                  <MessageStatus state={deliveryState(last.seq, conversation.deliveredUpTo, conversation.readUpTo)} />
                )}
                {last.type === "system" ? null : mine ? <span className="shrink-0">You:</span> : null}
                <span className={cn("truncate", last.deleted && "italic")}>
                  {last.deleted ? "This message was deleted" : last.preview || " "}
                </span>
              </>
            ) : (
              <span className="truncate italic">
                {conversation.type === "group" ? "No messages yet" : "Say hello 👋"}
              </span>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {conversation.group?.settings.sendPolicy === "admins" && <Megaphone className="size-3.5 text-muted-foreground" aria-label="Announcements only" />}
            {muted && <BellOff className="size-3.5 text-muted-foreground" aria-label="Muted" />}
            {unread > 0 && (
              <span
                className={cn(
                  "flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold",
                  muted ? "bg-muted-foreground/30 text-foreground" : "bg-primary text-primary-foreground",
                )}
                aria-label={`${unread} unread`}
              >
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </span>
        </span>
      </span>
    </Link>
  );
});
