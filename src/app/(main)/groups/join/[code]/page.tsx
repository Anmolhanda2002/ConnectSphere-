"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2, UsersRound } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/empty-state";
import { UserAvatar } from "@/components/common/user-avatar";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/api-client";
import { emitOrThrow } from "@/lib/chat/actions";
import { useChatStore } from "@/stores/chat-store";

interface Preview {
  name: string;
  description: string;
  avatarUrl: string | null;
  memberCount: number;
}

export default function JoinGroupPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["invite", code],
    queryFn: async () => (await api.get<{ group: Preview }>(`/api/groups/invite/${code}`)).group,
    retry: false,
  });

  const join = async () => {
    setJoining(true);
    try {
      const { conversation } = await emitOrThrow("group_join", { inviteCode: code });
      useChatStore.getState().upsertConversation(conversation);
      router.replace(`/chat/${conversation.id}`);
    } catch (error) {
      toast.error(errorMessage(error));
      setJoining(false);
    }
  };

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      {isLoading ? (
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      ) : isError || !data ? (
        <EmptyState
          icon={UsersRound}
          title="This invite link isn't valid"
          description="It may have been revoked by a group admin."
          action={
            <Button asChild variant="outline">
              <Link href="/groups">Go to groups</Link>
            </Button>
          }
        />
      ) : (
        <div className="w-full max-w-sm rounded-3xl border bg-surface p-8 text-center shadow-raised">
          <UserAvatar id={code} name={data.name} src={data.avatarUrl} group size="2xl" className="mx-auto" />
          <h1 className="mt-4 text-xl font-semibold">{data.name}</h1>
          <p className="text-sm text-muted-foreground">{data.memberCount} members</p>
          {data.description && <p className="mt-3 text-sm text-muted-foreground">{data.description}</p>}
          <Button className="mt-6 w-full" size="lg" onClick={() => void join()} disabled={joining}>
            {joining && <Loader2 className="animate-spin" />}
            Join group
          </Button>
        </div>
      )}
    </div>
  );
}
