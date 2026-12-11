"use client";

import { useQuery } from "@tanstack/react-query";
import { CheckCheck, Loader2, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/common/user-avatar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api-client";
import { emit } from "@/lib/chat/actions";
import { cn } from "@/lib/utils";
import { sortConversations, useChatStore } from "@/stores/chat-store";
import type { MemberDTO, MessageDTO } from "@/types/chat";

export function ForwardDialog({ message, onClose }: { message: MessageDTO | null; onClose: () => void }) {
  const conversations = useChatStore((s) => s.conversations);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [sending, setSending] = useState(false);
  const list = useMemo(
    () =>
      sortConversations(conversations).filter(
        (c) => c.membership === "active" && !c.blocked && c.title.toLowerCase().includes(query.toLowerCase()),
      ),
    [conversations, query],
  );

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 5 ? s : [...s, id]));

  const forward = async () => {
    if (!message) return;
    setSending(true);
    const res = await emit("message_forward", { messageId: message.id, conversationIds: selected });
    setSending(false);
    if (!res.ok) {
      toast.error(res.error.message);
      return;
    }
    toast.success(`Forwarded to ${selected.length} chat${selected.length > 1 ? "s" : ""}`);
    setSelected([]);
    onClose();
  };

  return (
    <Dialog open={!!message} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Forward message</DialogTitle>
          <DialogDescription>Choose up to 5 chats.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats" className="h-10 pl-9" />
        </div>
        <ul className="-mx-2 max-h-80 overflow-y-auto">
          {list.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => toggle(c.id)}
                className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-accent", selected.includes(c.id) && "bg-accent")}
              >
                <UserAvatar id={c.peer?.id ?? c.id} name={c.title} src={c.avatarUrl} group={c.type === "group"} size="md" />
                <span className="flex-1 truncate font-medium">{c.title}</span>
                <span className={cn("size-5 rounded-full border", selected.includes(c.id) && "border-primary bg-primary")} />
              </button>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button onClick={() => void forward()} disabled={selected.length === 0 || sending}>
            {sending && <Loader2 className="animate-spin" />}
            Forward
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReceiptSection({ title, members, read }: { title: string; members: MemberDTO[]; read: boolean }) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
        <CheckCheck className={cn("size-4", read ? "text-receipt-read" : "text-muted-foreground")} /> {title}
      </p>
      {members.length === 0 ? (
        <p className="text-sm text-muted-foreground">No one yet</p>
      ) : (
        <ul className="space-y-2">
          {members.map((m) => (
            <li key={m.user.id} className="flex items-center gap-3">
              <UserAvatar id={m.user.id} name={m.user.name} src={m.user.avatarUrl} size="sm" />
              <span className="text-sm">{m.user.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MessageInfoDialog({ message, onClose }: { message: MessageDTO | null; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["receipts", message?.id],
    queryFn: () => api.get<{ readBy: MemberDTO[]; deliveredTo: MemberDTO[] }>(`/api/messages/${message!.id}/receipts`),
    enabled: !!message,
  });
  return (
    <Dialog open={!!message} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Message info</DialogTitle>
          <DialogDescription className="line-clamp-2">{message?.text || "Attachment"}</DialogDescription>
        </DialogHeader>
        {isLoading ? (
          <Loader2 className="mx-auto size-5 animate-spin" />
        ) : (
          data && (
            <div className="space-y-5">
              <ReceiptSection title="Read by" members={data.readBy} read />
              <ReceiptSection title="Delivered to" members={data.deliveredTo} read={false} />
            </div>
          )
        )}
      </DialogContent>
    </Dialog>
  );
}

export function DeleteMessageDialog({
  message,
  canDeleteForEveryone,
  onClose,
}: {
  message: MessageDTO | null;
  canDeleteForEveryone: boolean;
  onClose: () => void;
}) {
  const remove = async (scope: "me" | "everyone") => {
    if (!message) return;
    const res = await emit("message_delete", { messageId: message.id, scope });
    if (!res.ok) toast.error(res.error.message);
    else if (scope === "me") useChatStore.getState().removeMessage(message.conversationId, message.id);
    onClose();
  };
  return (
    <AlertDialog open={!!message} onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete message?</AlertDialogTitle>
          <AlertDialogDescription>
            {canDeleteForEveryone
              ? "Delete it just for you, or remove it from everyone's chat."
              : "This removes the message from your view only."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button variant="outline" onClick={() => void remove("me")}>
            Delete for me
          </Button>
          {canDeleteForEveryone && (
            <AlertDialogAction onClick={() => void remove("everyone")} className="bg-destructive text-white hover:bg-destructive/90">
              Delete for everyone
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
