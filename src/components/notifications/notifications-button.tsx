"use client";

import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import { AtSign, Bell, CheckCheck, Heart, Megaphone, PhoneMissed, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { UserAvatar } from "@/components/common/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import type { NotificationDTO, NotificationType } from "@/types/chat";

const ICON: Record<NotificationType, typeof Bell> = {
  new_message: AtSign,
  group_invitation: UserPlus,
  group_member_added: UserPlus,
  message_reaction: Heart,
  missed_call: PhoneMissed,
  incoming_call: PhoneMissed,
  group_announcement: Megaphone,
};

interface Page {
  items: NotificationDTO[];
  nextCursor: string | null;
  unreadCount: number;
}

export function NotificationsButton({ align = "end", side = "right" }: { align?: "start" | "end"; side?: "right" | "bottom" }) {
  const unread = useChatStore((s) => s.notificationsUnread);
  const setUnread = useChatStore((s) => s.setNotificationsUnread);
  const queryClient = useQueryClient();
  const query = useInfiniteQuery({
    queryKey: ["notifications"],
    queryFn: ({ pageParam }) => api.get<Page>(`/api/notifications${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`),
    initialPageParam: "" as string,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  const firstPage = query.data?.pages[0];
  useEffect(() => {
    if (firstPage) setUnread(firstPage.unreadCount);
  }, [firstPage, setUnread]);

  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  const markAll = async () => {
    const { unreadCount } = await api.post<{ unreadCount: number }>("/api/notifications/read", { all: true });
    setUnread(unreadCount);
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  const markOne = async (n: NotificationDTO) => {
    if (n.readAt) return;
    const { unreadCount } = await api.post<{ unreadCount: number }>("/api/notifications/read", { ids: [n.id] });
    setUnread(unreadCount);
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-lg" className="relative" aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}>
          <Bell />
          {unread > 0 && (
            <Badge className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 text-[10px]">{unread > 99 ? "99+" : unread}</Badge>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent side={side} align={align} className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="font-semibold">Notifications</p>
          <Button variant="ghost" size="sm" onClick={markAll} disabled={!unread}>
            <CheckCheck /> Mark all read
          </Button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto">
          {items.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>
          )}
          {items.map((n) => {
            const Icon = ICON[n.type];
            const href = n.conversationId ? `/chat/${n.conversationId}` : n.type === "missed_call" ? "/calls" : "#";
            return (
              <Link
                key={n.id}
                href={href}
                onClick={() => void markOne(n)}
                className={cn("flex gap-3 border-b px-4 py-3 transition-colors last:border-0 hover:bg-accent", !n.readAt && "bg-primary/5")}
              >
                <span className="relative">
                  {n.actor ? (
                    <UserAvatar id={n.actor.id} name={n.actor.name} src={n.actor.avatarUrl} size="md" />
                  ) : (
                    <span className="flex size-10 items-center justify-center rounded-full bg-accent text-accent-foreground">
                      <Icon className="size-4" />
                    </span>
                  )}
                  <span className="absolute -right-1 -bottom-1 flex size-5 items-center justify-center rounded-full bg-surface ring-2 ring-surface">
                    <Icon className="size-3 text-primary" />
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm">{n.text}</span>
                  <span className="text-xs text-muted-foreground">
                    {formatDistanceToNowStrict(new Date(n.createdAt), { addSuffix: true })}
                  </span>
                </span>
                {!n.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
              </Link>
            );
          })}
          {query.hasNextPage && (
            <div className="p-2">
              <Button variant="ghost" className="w-full" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                Load more
              </Button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
