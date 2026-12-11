import { MessagesSquare } from "lucide-react";
import type { Metadata } from "next";
import { LogoMark } from "@/components/brand/logo";

export const metadata: Metadata = { title: "Chats" };

export default function ChatIndexPage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 bg-chat-canvas px-6 text-center">
      <LogoMark className="size-16 opacity-90" />
      <div className="space-y-2">
        <h2 className="text-xl font-semibold">Pick up where you left off</h2>
        <p className="max-w-sm text-sm text-muted-foreground">
          Select a conversation, or start a new one with the{" "}
          <MessagesSquare className="inline size-4 align-text-bottom" aria-label="new chat" /> button.
        </p>
      </div>
    </div>
  );
}
