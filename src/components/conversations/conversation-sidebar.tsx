"use client";

import { useQuery } from "@tanstack/react-query";
import { Loader2, MessageSquarePlus, Search, UsersRound, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/empty-state";
import { UserAvatar } from "@/components/common/user-avatar";
import { NotificationsButton } from "@/components/notifications/notifications-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api, errorMessage } from "@/lib/api-client";
import { formatListTime } from "@/lib/format";
import { sortConversations, useChatStore } from "@/stores/chat-store";
import type { ConversationDTO, MessageDTO, UserSummary } from "@/types/chat";
import { ConversationListItem } from "./conversation-list-item";
import { NewChatDialog, NewGroupDialog, openPrivateChat } from "./new-chat-dialogs";

type Filter = "all" | "unread" | "personal" | "groups";

const FILTERS: Record<Filter, (c: ConversationDTO) => boolean> = {
  all: () => true,
  unread: (c) => c.unreadCount > 0,
  personal: (c) => c.type === "private",
  groups: (c) => c.type === "group",
};

interface SearchResults {
  users: UserSummary[];
  conversations: ConversationDTO[];
  messages: MessageDTO[];
}

export function ConversationSidebar() {
  const params = useParams<{ conversationId?: string }>();
  const meId = useChatStore((s) => s.meId)!;
  const loaded = useChatStore((s) => s.conversationsLoaded);
  const map = useChatStore((s) => s.conversations);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();

  const conversations = useMemo(() => {
    const list = sortConversations(map).filter(FILTERS[filter]);
    return term ? list.filter((c) => c.title.toLowerCase().includes(term) || c.peer?.username.includes(term.replace(/^@/, ""))) : list;
  }, [map, filter, term]);

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 px-4 pt-4 pb-2">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold tracking-tight">Chats</h1>
          <div className="flex items-center gap-1">
            <span className="md:hidden">
              <NotificationsButton side="bottom" align="end" />
            </span>
            <Tooltip>
              <NewGroupDialog>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-lg" aria-label="New group">
                    <UsersRound />
                  </Button>
                </TooltipTrigger>
              </NewGroupDialog>
              <TooltipContent>New group</TooltipContent>
            </Tooltip>
            <Tooltip>
              <NewChatDialog>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-lg" aria-label="New chat">
                    <MessageSquarePlus />
                  </Button>
                </TooltipTrigger>
              </NewChatDialog>
              <TooltipContent>New chat</TooltipContent>
            </Tooltip>
          </div>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats, people and messages"
            className="h-10 rounded-xl bg-muted/60 pr-9 pl-9"
            aria-label="Search"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-0.5 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
        {!term && (
          <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
            <TabsList className="grid w-full grid-cols-4">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="unread">Unread</TabsTrigger>
              <TabsTrigger value="personal">Personal</TabsTrigger>
              <TabsTrigger value="groups">Groups</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {!loaded ? (
          <div className="space-y-1 px-1 pt-2">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 px-2 py-2.5">
                <Skeleton className="size-12 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3 w-3/4" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <>
            {term && <p className="px-3 pt-2 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">Chats</p>}
            {conversations.map((c) => (
              <ConversationListItem key={c.id} conversation={c} active={c.id === params.conversationId} meId={meId} />
            ))}
            {conversations.length === 0 && !term && (
              <EmptyState
                icon={MessageSquarePlus}
                title={filter === "all" ? "No conversations yet" : "Nothing here"}
                description={filter === "all" ? "Start a chat with someone or create a group." : undefined}
                action={
                  filter === "all" ? (
                    <NewChatDialog>
                      <Button>Start a chat</Button>
                    </NewChatDialog>
                  ) : undefined
                }
              />
            )}
            {term.length >= 2 && <GlobalSearchResults term={term} />}
          </>
        )}
      </div>
    </div>
  );
}

function GlobalSearchResults({ term }: { term: string }) {
  const debounced = useDebouncedValue(term, 300);
  const router = useRouter();
  const focus = useChatStore((s) => s.focus);
  const conversations = useChatStore((s) => s.conversations);
  const { data, isFetching } = useQuery({
    queryKey: ["global-search", debounced],
    queryFn: () => api.get<SearchResults>(`/api/search?scope=all&q=${encodeURIComponent(debounced)}`),
    enabled: debounced.length >= 2,
    staleTime: 15_000,
  });

  const startChat = async (u: UserSummary) => {
    try {
      router.push(`/chat/${await openPrivateChat(u.id)}`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <div className="mt-3 space-y-3">
      {isFetching && !data && (
        <div className="flex justify-center py-4">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      )}
      {data && data.users.length > 0 && (
        <section>
          <p className="px-3 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">People</p>
          {data.users.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => void startChat(u)}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-accent/70"
            >
              <UserAvatar id={u.id} name={u.name} src={u.avatarUrl} size="md" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{u.name}</span>
                <span className="block truncate text-sm text-muted-foreground">@{u.username}</span>
              </span>
            </button>
          ))}
        </section>
      )}
      {data && data.messages.length > 0 && (
        <section>
          <p className="px-3 pb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">Messages</p>
          {data.messages.map((m) => {
            const c = conversations[m.conversationId];
            return (
              <Link
                key={m.id}
                href={`/chat/${m.conversationId}`}
                onClick={() => focus(m.conversationId, m.seq)}
                className="block rounded-xl px-3 py-2 hover:bg-accent/70"
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-medium">{c?.title ?? "Conversation"}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatListTime(m.createdAt)}</span>
                </span>
                <span className="line-clamp-2 text-sm text-muted-foreground">{m.text || m.attachments[0]?.fileName}</span>
              </Link>
            );
          })}
        </section>
      )}
      {data && !isFetching && data.users.length === 0 && data.messages.length === 0 && (
        <p className="px-3 py-4 text-center text-sm text-muted-foreground">No people or messages match &ldquo;{term}&rdquo;.</p>
      )}
    </div>
  );
}
