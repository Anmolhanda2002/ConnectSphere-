"use client";

import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { ConversationSidebar } from "@/components/conversations/conversation-sidebar";
import { cn } from "@/lib/utils";

/**
 * Two panes on desktop (list + conversation). On mobile only one is visible
 * at a time: the list on /chat, the conversation on /chat/[id].
 */
export function ChatPanes({ children }: { children: ReactNode }) {
  const { conversationId } = useParams<{ conversationId?: string }>();
  return (
    <div className="flex min-w-0 flex-1">
      <aside
        className={cn(
          "w-full shrink-0 border-r bg-sidebar md:w-[340px] lg:w-[380px]",
          conversationId ? "hidden md:block" : "block",
        )}
      >
        <ConversationSidebar />
      </aside>
      <section className={cn("min-w-0 flex-1", conversationId ? "flex" : "hidden md:flex")}>{children}</section>
    </div>
  );
}
