"use client";

import {
  ChevronDown,
  Copy,
  Forward,
  Info,
  Megaphone,
  Pencil,
  Pin,
  PinOff,
  Reply,
  RotateCcw,
  SmilePlus,
  Star,
  StarOff,
  Trash2,
} from "lucide-react";
import { memo, useRef, useState } from "react";
import { toast } from "sonner";
import { useChat } from "@/components/chat/chat-context";
import { TEXT_COLOR } from "@/components/common/user-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { deliverPending, discardPending, emit } from "@/lib/chat/actions";
import { colorSlot, formatMessageTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import type { MessageDTO } from "@/types/chat";
import { MessageContent } from "./message-content";
import { MessageStatus, type DeliveryState } from "./message-status";

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];

export interface BubbleProps {
  message: MessageDTO;
  /** First message of a run from the same sender (shows name/tail). */
  first: boolean;
  status?: DeliveryState;
  pending?: { failed: boolean; error?: string; retryable: boolean };
  highlighted?: boolean;
}

async function react(message: MessageDTO, emoji: string | null) {
  const res = await emit("message_reaction", { messageId: message.id, emoji });
  if (!res.ok) toast.error(res.error.message);
  else useChatStore.getState().setReactions(message.conversationId, message.id, res.data.reactions, res.data.myReaction);
}

function ReactionPicker({ message, onDone }: { message: MessageDTO; onDone?: () => void }) {
  return (
    <div className="flex items-center gap-1">
      {QUICK_REACTIONS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => {
            void react(message, message.myReaction === emoji ? null : emoji);
            onDone?.();
          }}
          className={cn(
            "flex size-9 items-center justify-center rounded-full text-xl transition-transform hover:scale-125",
            message.myReaction === emoji && "bg-accent",
          )}
          aria-label={`React ${emoji}`}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

export const MessageBubble = memo(function MessageBubble({ message: m, first, status, pending, highlighted }: BubbleProps) {
  const { conversation, meId, isAdmin, canSend, userById, jumpTo, openForward, openInfo, openDelete } = useChat();
  const setReplyTo = useChatStore((s) => s.setReplyTo);
  const setEditing = useChatStore((s) => s.setEditing);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const outgoing = m.senderId === meId;
  const deleted = !!m.deletedAt;
  const isPending = !!pending;
  const sender = userById(m.senderId);
  const showName = conversation.type === "group" && !outgoing && first;
  const interactive = !deleted && !isPending;
  const canEdit = outgoing && interactive && canSend && m.type !== "location" && m.type !== "contact";

  // Long-press opens the menu on touch devices.
  const onTouchStart = () => {
    if (!interactive) return;
    pressTimer.current = setTimeout(() => setMenuOpen(true), 450);
  };
  const cancelPress = () => pressTimer.current && clearTimeout(pressTimer.current);

  return (
    <div
      className={cn("group/msg flex px-3 sm:px-6", outgoing ? "justify-end" : "justify-start", first ? "mt-2.5" : "mt-0.5")}
      data-seq={m.seq}
    >
      <div className={cn("relative flex max-w-[85%] items-end gap-1 sm:max-w-[70%]", outgoing && "flex-row-reverse")}>
        <div
          onContextMenu={(e) => {
            if (!interactive) return;
            e.preventDefault();
            setMenuOpen(true);
          }}
          onTouchStart={onTouchStart}
          onTouchEnd={cancelPress}
          onTouchMove={cancelPress}
          className={cn(
            "relative min-w-[88px] rounded-bubble px-3 pt-2 pb-1.5 shadow-soft transition-[box-shadow,background-color] duration-500",
            outgoing ? "bg-bubble-outgoing text-bubble-outgoing-foreground" : "bg-bubble-incoming text-bubble-incoming-foreground",
            first && (outgoing ? "rounded-tr-md" : "rounded-tl-md"),
            highlighted && "ring-4 ring-highlight/60",
            pending?.failed && "opacity-80",
          )}
        >
          {showName && (
            <p className={cn("mb-0.5 text-[13px] font-semibold", TEXT_COLOR[colorSlot(m.senderId ?? "")])}>
              {sender?.name ?? "Unknown"}
            </p>
          )}
          {m.announcement && (
            <p className={cn("mb-1 flex items-center gap-1 text-xs font-semibold", outgoing ? "text-primary-foreground/85" : "text-primary")}>
              <Megaphone className="size-3.5" /> Announcement
            </p>
          )}
          {m.forwarded && !deleted && (
            <p className={cn("mb-0.5 flex items-center gap-1 text-xs italic", outgoing ? "text-primary-foreground/75" : "text-muted-foreground")}>
              <Forward className="size-3" /> Forwarded
            </p>
          )}
          {m.replyTo && !deleted && (
            <button
              type="button"
              onClick={() => !m.replyTo!.deleted && m.replyTo!.seq > 0 && jumpTo(m.replyTo!.seq)}
              className={cn(
                "mb-1.5 block w-full rounded-lg border-l-4 px-2 py-1 text-left text-sm",
                outgoing ? "border-primary-foreground/70 bg-primary-foreground/15" : "border-primary bg-muted",
              )}
            >
              <span className={cn("block text-xs font-semibold", outgoing ? "text-primary-foreground" : "text-primary")}>
                {m.replyTo.senderId === meId ? "You" : (userById(m.replyTo.senderId)?.name ?? "Message")}
              </span>
              <span className={cn("line-clamp-2", outgoing ? "text-primary-foreground/85" : "text-muted-foreground", m.replyTo.deleted && "italic")}>
                {m.replyTo.deleted ? "Original message was deleted" : m.replyTo.preview || "Attachment"}
              </span>
            </button>
          )}

          {deleted ? (
            <p className={cn("text-[15px] italic", outgoing ? "text-primary-foreground/80" : "text-muted-foreground")}>
              This message was deleted
            </p>
          ) : (
            <MessageContent m={m} outgoing={outgoing} />
          )}

          <span
            className={cn(
              "float-right mt-1 ml-3 flex translate-y-0.5 items-center gap-1 text-[11px] select-none",
              outgoing ? "text-primary-foreground/75" : "text-muted-foreground",
            )}
          >
            {m.pinnedAt && <Pin className="size-3" aria-label="Pinned" />}
            {m.starred && <Star className="size-3 fill-current" aria-label="Starred" />}
            {m.editedAt && !deleted && <span>edited</span>}
            <time dateTime={m.createdAt}>{formatMessageTime(m.createdAt)}</time>
            {outgoing && !deleted && (
              <MessageStatus
                state={pending ? (pending.failed ? "failed" : "sending") : (status ?? "sent")}
                className={outgoing && status !== "read" ? "text-primary-foreground/75" : undefined}
              />
            )}
          </span>

          {m.reactions.length > 0 && !deleted && (
            <div className="absolute -bottom-3.5 left-3 flex gap-1">
              {m.reactions.slice(0, 4).map((r) => (
                <button
                  key={r.emoji}
                  type="button"
                  onClick={() => void react(m, m.myReaction === r.emoji ? null : r.emoji)}
                  className={cn(
                    "flex items-center gap-0.5 rounded-full border bg-surface px-1.5 py-0.5 text-xs text-foreground shadow-soft",
                    m.myReaction === r.emoji && "border-primary bg-accent",
                  )}
                  aria-label={`${r.emoji} ${r.count}`}
                >
                  <span>{r.emoji}</span>
                  {r.count > 1 && <span className="text-muted-foreground">{r.count}</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {pending?.failed && (
          <div className="flex flex-col items-center gap-1 self-center">
            {pending.retryable && (
              <button
                type="button"
                onClick={() => void deliverPending(m.clientMessageId!)}
                className="rounded-full p-1.5 text-destructive hover:bg-destructive/10"
                aria-label="Retry sending"
                title={pending.error}
              >
                <RotateCcw className="size-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => discardPending(m.clientMessageId!)}
              className="rounded-full p-1.5 text-muted-foreground hover:bg-muted"
              aria-label="Discard message"
              title={pending.error}
            >
              <Trash2 className="size-4" />
            </button>
          </div>
        )}

        {interactive && (
          <div className={cn("flex items-center gap-0.5 self-center opacity-0 transition-opacity group-hover/msg:opacity-100 focus-within:opacity-100", (menuOpen || pickerOpen) && "opacity-100")}>
            {canSend && (
              <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                <PopoverTrigger asChild>
                  <button type="button" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted" aria-label="Add reaction">
                    <SmilePlus className="size-4" />
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" className="w-auto rounded-full p-1">
                  <ReactionPicker message={m} onDone={() => setPickerOpen(false)} />
                </PopoverContent>
              </Popover>
            )}
            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger asChild>
                <button type="button" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted" aria-label="Message actions">
                  <ChevronDown className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align={outgoing ? "end" : "start"} className="w-52">
                {canSend && (
                  <div className="px-1 py-1 sm:hidden">
                    <ReactionPicker message={m} onDone={() => setMenuOpen(false)} />
                  </div>
                )}
                {canSend && (
                  <DropdownMenuItem onClick={() => setReplyTo(conversation.id, m)}>
                    <Reply /> Reply
                  </DropdownMenuItem>
                )}
                {m.text && (
                  <DropdownMenuItem
                    onClick={() => {
                      void navigator.clipboard.writeText(m.text).then(() => toast.success("Copied"));
                    }}
                  >
                    <Copy /> Copy text
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => openForward(m)}>
                  <Forward /> Forward
                </DropdownMenuItem>
                {canEdit && (
                  <DropdownMenuItem onClick={() => setEditing(conversation.id, m)}>
                    <Pencil /> Edit
                  </DropdownMenuItem>
                )}
                {canSend && (conversation.type === "private" || isAdmin || conversation.group?.settings.editInfoPolicy === "all") && (
                  <DropdownMenuItem
                    onClick={async () => {
                      const res = await emit("message_pin", { messageId: m.id, pinned: !m.pinnedAt });
                      if (!res.ok) toast.error(res.error.message);
                    }}
                  >
                    {m.pinnedAt ? <PinOff /> : <Pin />} {m.pinnedAt ? "Unpin" : "Pin"}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onClick={async () => {
                    const res = await emit("message_star", { messageId: m.id, starred: !m.starred });
                    if (!res.ok) toast.error(res.error.message);
                  }}
                >
                  {m.starred ? <StarOff /> : <Star />} {m.starred ? "Unstar" : "Star"}
                </DropdownMenuItem>
                {outgoing && (
                  <DropdownMenuItem onClick={() => openInfo(m)}>
                    <Info /> Message info
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => openDelete(m)}>
                  <Trash2 /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
    </div>
  );
});

export function SystemMessage({ message }: { message: MessageDTO }) {
  return (
    <div className="my-2 flex justify-center px-6">
      <span className="rounded-lg bg-surface/90 px-3 py-1 text-center text-xs text-muted-foreground shadow-soft">{message.text}</span>
    </div>
  );
}
