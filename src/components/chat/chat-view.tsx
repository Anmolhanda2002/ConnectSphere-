"use client";

import { MessageSquareOff } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/common/empty-state";
import { MessageList } from "@/components/messages/message-list";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useConversationDetail } from "@/hooks/use-conversation-detail";
import { emit, loadLatestMessages, markRead, refreshConversation } from "@/lib/chat/actions";
import { useChatStore } from "@/stores/chat-store";
import type { MessageDTO, UserSummary } from "@/types/chat";
import { ChatContextProvider, type ChatContextValue } from "./chat-context";
import { ChatHeader } from "./chat-header";
import { Composer } from "./composer";
import { ConversationInfoPanel } from "./conversation-info-panel";
import { DeleteMessageDialog, ForwardDialog, MessageInfoDialog } from "./message-dialogs";

function useIsWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return wide;
}

export function ChatView({ conversationId }: { conversationId: string }) {
  const conversation = useChatStore((s) => s.conversations[conversationId]);
  const loaded = useChatStore((s) => s.conversationsLoaded);
  const meId = useChatStore((s) => s.meId)!;
  const messagesLoaded = useChatStore((s) => !!s.messages[conversationId]?.loaded);
  const focus = useChatStore((s) => s.focus);
  const setActive = useChatStore((s) => s.setActive);
  const detail = useConversationDetail(conversationId);
  const [panel, setPanel] = useState<null | "info" | "search">(null);
  const [notFound, setNotFound] = useState(false);
  const [forwarding, setForwarding] = useState<MessageDTO | null>(null);
  const [info, setInfo] = useState<MessageDTO | null>(null);
  const [deleting, setDeleting] = useState<MessageDTO | null>(null);
  const wide = useIsWide();

  useEffect(() => {
    setActive(conversationId);
    return () => setActive(null);
  }, [conversationId, setActive]);

  // Conversation opened by direct link before (or outside) the list.
  useEffect(() => {
    if (!loaded || conversation) return;
    void refreshConversation(conversationId).then((c) => !c && setNotFound(true));
  }, [loaded, conversation, conversationId]);

  useEffect(() => {
    if (!conversation || messagesLoaded) return;
    void loadLatestMessages(conversationId).catch(() => setNotFound(true));
  }, [conversation, messagesLoaded, conversationId]);

  // Make sure the header can show the peer's presence even for chats opened
  // directly by URL (the bridge subscribes list peers on connect).
  const peerId = conversation?.peer && !conversation.peer.deleted ? conversation.peer.id : null;
  const knowsPresence = useChatStore((s) => (peerId ? peerId in s.presence : true));
  useEffect(() => {
    if (!peerId || knowsPresence) return;
    void emit("presence_subscribe", { userIds: [peerId] }).then((res) => {
      if (res.ok) for (const p of res.data.presences) useChatStore.getState().setPresence(p);
    });
  }, [peerId, knowsPresence]);

  // Opening a conversation counts as reading it once its messages are on screen.
  useEffect(() => {
    if (conversation && messagesLoaded && conversation.unreadCount === 0 && conversation.lastSeq > conversation.myLastReadSeq) {
      markRead(conversationId, conversation.lastSeq);
    }
  }, [conversation, messagesLoaded, conversationId]);

  const users = new Map<string, UserSummary>();
  for (const m of detail.data?.members ?? []) users.set(m.user.id, m.user);
  if (conversation?.peer) users.set(conversation.peer.id, conversation.peer);
  const userById = (id: string | null) => (id ? users.get(id) : undefined);
  const jumpTo = (seq: number) => focus(conversationId, seq);

  if (notFound) {
    return (
      <div className="flex flex-1 items-center justify-center bg-chat-canvas">
        <EmptyState
          icon={MessageSquareOff}
          title="Conversation not found"
          description="It may have been removed, or you don't have access to it."
          action={
            <Button asChild variant="outline">
              <Link href="/chat">Back to chats</Link>
            </Button>
          }
        />
      </div>
    );
  }
  if (!conversation) {
    return <div className="flex-1 bg-chat-canvas" aria-busy="true" />;
  }

  const isAdmin = conversation.group?.myRole === "owner" || conversation.group?.myRole === "admin";
  const canSend =
    conversation.membership === "active" &&
    !conversation.blocked &&
    !conversation.peer?.deleted &&
    (conversation.type === "private" || conversation.group?.settings.sendPolicy !== "admins" || isAdmin);

  const ctx: ChatContextValue = {
    conversation,
    meId,
    isAdmin,
    canSend,
    userById,
    jumpTo,
    openForward: setForwarding,
    openInfo: setInfo,
    openDelete: setDeleting,
  };

  const panelNode = panel && <ConversationInfoPanel key={panel} mode={panel} onClose={() => setPanel(null)} />;

  return (
    <ChatContextProvider value={ctx}>
      <div className="flex min-w-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col bg-chat-canvas">
          <ChatHeader onToggleInfo={() => setPanel((p) => (p === "info" ? null : "info"))} onSearch={() => setPanel("search")} />
          <MessageList key={conversationId} conversationId={conversationId} />
          <Composer key={`composer-${conversationId}`} />
        </div>
        {wide ? (
          panelNode
        ) : (
          <Sheet open={!!panel} onOpenChange={(o) => !o && setPanel(null)}>
            <SheetContent side="right" className="w-full p-0 sm:max-w-md [&>button]:hidden">
              <SheetTitle className="sr-only">Conversation details</SheetTitle>
              {panelNode}
            </SheetContent>
          </Sheet>
        )}
      </div>
      <ForwardDialog message={forwarding} onClose={() => setForwarding(null)} />
      <MessageInfoDialog message={info} onClose={() => setInfo(null)} />
      <DeleteMessageDialog
        message={deleting}
        canDeleteForEveryone={!!deleting && conversation.membership === "active" && (deleting.senderId === meId || (conversation.type === "group" && isAdmin))}
        onClose={() => setDeleting(null)}
      />
    </ChatContextProvider>
  );
}
