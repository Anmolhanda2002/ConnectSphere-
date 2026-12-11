import type { ReactNode } from "react";
import { ChatPanes } from "@/components/conversations/chat-panes";

// Client-rendered pane layout (depends on the open conversation): opt out of
// instant-navigation validation, which needs a server-rendered segment.
export const instant = false;

export default function ChatLayout({ children }: { children: ReactNode }) {
  return <ChatPanes>{children}</ChatPanes>;
}
