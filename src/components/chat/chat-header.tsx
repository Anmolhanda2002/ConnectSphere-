"use client";

import { ArrowLeft, Info, Phone, Search, Video } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { UserAvatar } from "@/components/common/user-avatar";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { startCall } from "@/lib/calls/call-manager";
import { formatLastSeen } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import { useChat } from "./chat-context";

function useSubtitle(): { text: string; highlight: boolean } {
  const { conversation, userById, meId } = useChat();
  const typing = useChatStore((s) => s.typing[conversation.id]);
  const presence = useChatStore((s) => (conversation.peer ? s.presence[conversation.peer.id] : undefined));
  const typers = Object.entries(typing ?? {}).filter(([id]) => id !== meId);

  if (typers.length > 0) {
    const recording = typers.some(([, e]) => e.kind === "audio");
    const verb = recording ? "recording audio…" : "typing…";
    if (conversation.type === "private") return { text: verb, highlight: true };
    const names = typers.map(([id]) => userById(id)?.name.split(" ")[0] ?? "Someone");
    return { text: `${names.slice(0, 2).join(", ")}${names.length > 2 ? ` and ${names.length - 2} more` : ""} ${verb}`, highlight: true };
  }
  if (conversation.type === "group") {
    return { text: `${conversation.group?.memberCount ?? 0} members`, highlight: false };
  }
  if (conversation.peer?.deleted) return { text: "", highlight: false };
  if (presence?.inCall) return { text: "on a call", highlight: false };
  if (presence?.online) return { text: "online", highlight: true };
  if (presence?.lastSeenAt) return { text: formatLastSeen(presence.lastSeenAt), highlight: false };
  return { text: `@${conversation.peer?.username ?? ""}`, highlight: false };
}

export function ChatHeader({ onToggleInfo, onSearch }: { onToggleInfo: () => void; onSearch: () => void }) {
  const { conversation, canSend } = useChat();
  const online = useChatStore((s) => (conversation.peer ? s.presence[conversation.peer.id]?.online : null));
  const subtitle = useSubtitle();
  const canCall = conversation.type === "private" && canSend && !!conversation.peer;

  const call = async (media: "audio" | "video") => {
    try {
      await startCall(conversation.id, conversation.peer!, media);
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <header className="flex h-16 shrink-0 items-center gap-2 border-b bg-surface/90 px-2 backdrop-blur sm:px-4">
      <Button asChild variant="ghost" size="icon-lg" className="md:hidden" aria-label="Back to chats">
        <Link href="/chat">
          <ArrowLeft />
        </Link>
      </Button>
      <button type="button" onClick={onToggleInfo} className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-1 text-left">
        <UserAvatar
          id={conversation.peer?.id ?? conversation.id}
          name={conversation.title}
          src={conversation.avatarUrl}
          group={conversation.type === "group"}
          online={online}
          size="md"
        />
        <span className="min-w-0">
          <span className="block truncate font-semibold">{conversation.title}</span>
          <span className={cn("block truncate text-xs", subtitle.highlight ? "text-highlight" : "text-muted-foreground")}>
            {subtitle.text || " "}
          </span>
        </span>
      </button>
      <div className="flex items-center">
        {canCall && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-lg" onClick={() => void call("audio")} aria-label="Voice call">
                  <Phone />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Voice call</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-lg" onClick={() => void call("video")} aria-label="Video call">
                  <Video />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Video call</TooltipContent>
            </Tooltip>
          </>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-lg" onClick={onSearch} aria-label="Search in conversation">
              <Search />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Search</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-lg" onClick={onToggleInfo} aria-label="Conversation info">
              <Info />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Info</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}
