"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Loader2, MessageCircle, MoreVertical, Search, UserMinus, UserPlus, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/common/empty-state";
import { UserAvatar } from "@/components/common/user-avatar";
import { openPrivateChat } from "@/components/conversations/new-chat-dialogs";
import { useContacts } from "@/components/conversations/user-picker";
import { PageShell } from "@/components/layout/page-shell";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api, errorMessage } from "@/lib/api-client";
import { formatLastSeen } from "@/lib/format";
import { useChatStore } from "@/stores/chat-store";
import type { UserSummary } from "@/types/chat";

function PersonRow({ user, isContact, isBlocked }: { user: UserSummary; isContact: boolean; isBlocked?: boolean }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const presence = useChatStore((s) => s.presence[user.id]);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast.success(done);
      void queryClient.invalidateQueries({ queryKey: ["contacts"] });
      void queryClient.invalidateQueries({ queryKey: ["blocked"] });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
  return (
    <li className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-accent/60">
      <UserAvatar id={user.id} name={user.name} src={user.avatarUrl} online={presence?.online} size="md" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{user.name}</p>
        <p className="truncate text-sm text-muted-foreground">
          @{user.username}
          {presence?.online ? " · online" : presence?.lastSeenAt ? ` · ${formatLastSeen(presence.lastSeenAt)}` : ""}
        </p>
      </div>
      {!isBlocked && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Message ${user.name}`}
          onClick={async () => {
            try {
              router.push(`/chat/${await openPrivateChat(user.id)}`);
            } catch (error) {
              toast.error(errorMessage(error));
            }
          }}
        >
          <MessageCircle />
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`More options for ${user.name}`}>
            <MoreVertical />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {isBlocked ? (
            <DropdownMenuItem onClick={() => void run(() => api.delete(`/api/blocks/${user.id}`), `Unblocked ${user.name}`)}>
              <Ban /> Unblock
            </DropdownMenuItem>
          ) : (
            <>
              {isContact ? (
                <DropdownMenuItem onClick={() => void run(() => api.delete(`/api/contacts/${user.id}`), "Removed from contacts")}>
                  <UserMinus /> Remove contact
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => void run(() => api.post("/api/contacts", { userId: user.id }), "Added to contacts")}>
                  <UserPlus /> Add to contacts
                </DropdownMenuItem>
              )}
              <DropdownMenuItem variant="destructive" onClick={() => void run(() => api.post("/api/blocks", { userId: user.id }), `Blocked ${user.name}`)}>
                <Ban /> Block
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

export default function ContactsPage() {
  const contacts = useContacts();
  const [q, setQ] = useState("");
  const debounced = useDebouncedValue(q.trim(), 300);
  const search = useQuery({
    queryKey: ["user-search", debounced],
    queryFn: async () => (await api.get<{ users: UserSummary[] }>(`/api/users/search?q=${encodeURIComponent(debounced)}`)).users,
    enabled: debounced.length >= 2,
  });
  const blocked = useQuery({
    queryKey: ["blocked"],
    queryFn: async () => (await api.get<{ users: UserSummary[] }>("/api/blocks")).users,
  });
  const contactIds = new Set(contacts.data?.map((c) => c.id));

  return (
    <PageShell title="Contacts" description="People you talk to">
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find people by name or @username" className="h-11 rounded-xl pl-9" />
      </div>

      {debounced.length >= 2 ? (
        <section>
          <p className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">People</p>
          {search.isFetching && <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
          <ul>
            {search.data?.map((u) => (
              <PersonRow key={u.id} user={u} isContact={contactIds.has(u.id)} />
            ))}
          </ul>
          {search.data?.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No one found</p>}
        </section>
      ) : (
        <Tabs defaultValue="contacts">
          <TabsList>
            <TabsTrigger value="contacts">Contacts {contacts.data ? `(${contacts.data.length})` : ""}</TabsTrigger>
            <TabsTrigger value="blocked">Blocked {blocked.data?.length ? `(${blocked.data.length})` : ""}</TabsTrigger>
          </TabsList>
          <TabsContent value="contacts">
            {contacts.isLoading ? (
              <Loader2 className="mx-auto mt-6 size-5 animate-spin text-muted-foreground" />
            ) : contacts.data?.length ? (
              <ul>
                {contacts.data.map((u) => (
                  <PersonRow key={u.id} user={u} isContact />
                ))}
              </ul>
            ) : (
              <EmptyState icon={Users} title="No contacts yet" description="Search for people above and add them to your contacts." />
            )}
          </TabsContent>
          <TabsContent value="blocked">
            {blocked.data?.length ? (
              <ul>
                {blocked.data.map((u) => (
                  <PersonRow key={u.id} user={u} isContact={false} isBlocked />
                ))}
              </ul>
            ) : (
              <EmptyState icon={Ban} title="No blocked people" description="People you block can't message or call you." />
            )}
          </TabsContent>
        </Tabs>
      )}
    </PageShell>
  );
}
