"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Loader2, Phone, PhoneMissed, Video } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/empty-state";
import { UserAvatar } from "@/components/common/user-avatar";
import { PageShell } from "@/components/layout/page-shell";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api-client";
import { startCall } from "@/lib/calls/call-manager";
import { formatDuration, formatListTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CallDTO } from "@/types/chat";

const STATUS_LABEL: Record<CallDTO["status"], string> = {
  ringing: "Ringing",
  ongoing: "In progress",
  completed: "",
  missed: "Missed",
  rejected: "Declined",
  busy: "Busy",
  cancelled: "Cancelled",
  failed: "Failed",
};

export default function CallsPage() {
  const query = useInfiniteQuery({
    queryKey: ["calls"],
    queryFn: ({ pageParam }) => api.get<{ items: CallDTO[]; nextCursor: string | null }>(`/api/calls${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const calls = query.data?.pages.flatMap((p) => p.items) ?? [];

  const callBack = async (c: CallDTO, media: "audio" | "video") => {
    try {
      await startCall(c.conversationId, c.peer, media);
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <PageShell title="Calls" description="Recent voice and video calls">
      {query.isLoading ? (
        <Loader2 className="mx-auto size-6 animate-spin text-muted-foreground" />
      ) : calls.length === 0 ? (
        <EmptyState icon={Phone} title="No calls yet" description="Start a voice or video call from any one-to-one chat." />
      ) : (
        <ul className="space-y-1">
          {calls.map((c) => {
            const missed = c.direction === "incoming" && (c.status === "missed" || c.status === "cancelled");
            const Arrow = c.direction === "incoming" ? ArrowDownLeft : ArrowUpRight;
            return (
              <li key={c.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-accent/60">
                <UserAvatar id={c.peer.id} name={c.peer.name} src={c.peer.avatarUrl} size="md" />
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate font-medium", missed && "text-destructive")}>{c.peer.name}</p>
                  <p className="flex items-center gap-1 text-sm text-muted-foreground">
                    {missed ? <PhoneMissed className="size-3.5 text-destructive" /> : <Arrow className={cn("size-3.5", c.status === "completed" ? "text-success" : "")} />}
                    {c.media === "video" ? "Video" : "Voice"} · {formatListTime(c.startedAt)}
                    {c.status === "completed" ? ` · ${formatDuration(c.durationSec)}` : STATUS_LABEL[c.status] ? ` · ${STATUS_LABEL[c.status]}` : ""}
                  </p>
                </div>
                {!c.peer.deleted && (
                  <>
                    <Button variant="ghost" size="icon" onClick={() => void callBack(c, "audio")} aria-label={`Voice call ${c.peer.name}`}>
                      <Phone />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => void callBack(c, "video")} aria-label={`Video call ${c.peer.name}`}>
                      <Video />
                    </Button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {query.hasNextPage && (
        <Button variant="ghost" className="mt-4 w-full" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage}>
          Load more
        </Button>
      )}
    </PageShell>
  );
}
