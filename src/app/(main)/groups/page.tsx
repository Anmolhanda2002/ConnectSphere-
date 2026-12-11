"use client";

import { Link2, Loader2, Plus, UsersRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/empty-state";
import { UserAvatar } from "@/components/common/user-avatar";
import { NewGroupDialog } from "@/components/conversations/new-chat-dialogs";
import { PageShell } from "@/components/layout/page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/api-client";
import { emitOrThrow } from "@/lib/chat/actions";
import { sortConversations, useChatStore } from "@/stores/chat-store";

function extractCode(input: string): string | null {
  const trimmed = input.trim();
  const match = trimmed.match(/\/groups\/join\/([A-Za-z0-9_-]{8,32})/) ?? trimmed.match(/^([A-Za-z0-9_-]{8,32})$/);
  return match?.[1] ?? null;
}

export default function GroupsPage() {
  const conversations = useChatStore((s) => s.conversations);
  const loaded = useChatStore((s) => s.conversationsLoaded);
  const groups = useMemo(() => sortConversations(conversations).filter((c) => c.type === "group"), [conversations]);
  const [invite, setInvite] = useState("");
  const [joining, setJoining] = useState(false);
  const router = useRouter();

  const join = async () => {
    const code = extractCode(invite);
    if (!code) {
      toast.error("Paste a valid invite link");
      return;
    }
    setJoining(true);
    try {
      const { conversation } = await emitOrThrow("group_join", { inviteCode: code });
      useChatStore.getState().upsertConversation(conversation);
      router.push(`/chat/${conversation.id}`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setJoining(false);
    }
  };

  return (
    <PageShell
      title="Groups"
      description="Your groups and communities"
      actions={
        <NewGroupDialog>
          <Button>
            <Plus /> New group
          </Button>
        </NewGroupDialog>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void join();
        }}
        className="mb-6 flex gap-2 rounded-2xl border bg-surface p-3 shadow-soft"
      >
        <div className="relative flex-1">
          <Link2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={invite} onChange={(e) => setInvite(e.target.value)} placeholder="Paste an invite link to join a group" className="h-10 pl-9" />
        </div>
        <Button type="submit" variant="secondary" className="h-10" disabled={!invite.trim() || joining}>
          {joining && <Loader2 className="animate-spin" />}
          Join
        </Button>
      </form>

      {!loaded ? (
        <Loader2 className="mx-auto size-6 animate-spin text-muted-foreground" />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={UsersRound}
          title="No groups yet"
          description="Create a group to chat with several people at once, or join one with an invite link."
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {groups.map((g) => (
            <li key={g.id}>
              <Link href={`/chat/${g.id}`} className="flex items-center gap-3 rounded-2xl border bg-surface p-4 shadow-soft transition-shadow hover:shadow-raised">
                <UserAvatar id={g.id} name={g.title} src={g.avatarUrl} group size="lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{g.title}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {g.membership !== "active" ? "You're no longer a member" : `${g.group?.memberCount ?? 0} members`}
                  </p>
                </div>
                {g.group && g.group.myRole !== "member" && g.membership === "active" && (
                  <Badge variant="secondary">{g.group.myRole === "owner" ? "Owner" : "Admin"}</Badge>
                )}
                {g.unreadCount > 0 && <Badge>{g.unreadCount}</Badge>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
