"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, Loader2, Search } from "lucide-react";
import { useState } from "react";
import { UserAvatar } from "@/components/common/user-avatar";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { UserSummary } from "@/types/chat";

export function useContacts() {
  return useQuery({
    queryKey: ["contacts"],
    queryFn: async () => (await api.get<{ contacts: UserSummary[] }>("/api/contacts")).contacts,
    staleTime: 60_000,
  });
}

/** Search people by name/username; shows contacts when the search box is empty. */
export function UserPicker({
  selected,
  onToggle,
  excludeIds = [],
  multiple = false,
  autoFocus = true,
}: {
  selected: UserSummary[];
  onToggle: (user: UserSummary) => void;
  excludeIds?: string[];
  multiple?: boolean;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState("");
  const debounced = useDebouncedValue(q.trim(), 250);
  const contacts = useContacts();
  const search = useQuery({
    queryKey: ["user-search", debounced],
    queryFn: async () => (await api.get<{ users: UserSummary[] }>(`/api/users/search?q=${encodeURIComponent(debounced)}`)).users,
    enabled: debounced.length >= 2,
    staleTime: 30_000,
  });
  const source = debounced.length >= 2 ? search.data : contacts.data;
  const users = (source ?? []).filter((u) => !excludeIds.includes(u.id));
  const selectedIds = new Set(selected.map((u) => u.id));

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by name or @username"
          className="h-10 pl-9"
          autoFocus={autoFocus}
          aria-label="Search people"
        />
      </div>
      {multiple && selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((u) => (
            <button
              key={u.id}
              type="button"
              onClick={() => onToggle(u)}
              className="flex items-center gap-1.5 rounded-full bg-accent py-0.5 pr-2.5 pl-0.5 text-sm text-accent-foreground hover:bg-accent/70"
            >
              <UserAvatar id={u.id} name={u.name} src={u.avatarUrl} size="xs" />
              {u.name}
              <span aria-hidden>×</span>
            </button>
          ))}
        </div>
      )}
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {debounced.length >= 2 ? "Search results" : "Contacts"}
      </p>
      <ul className="-mx-2 max-h-72 overflow-y-auto">
        {(search.isFetching || contacts.isLoading) && users.length === 0 && (
          <li className="flex justify-center py-6">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </li>
        )}
        {!search.isFetching && users.length === 0 && (
          <li className="px-2 py-6 text-center text-sm text-muted-foreground">
            {debounced.length >= 2 ? "No one found" : "No contacts yet — search for people by name or username."}
          </li>
        )}
        {users.map((u) => {
          const isSelected = selectedIds.has(u.id);
          return (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => onToggle(u)}
                className={cn("flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-accent", isSelected && "bg-accent")}
              >
                <UserAvatar id={u.id} name={u.name} src={u.avatarUrl} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{u.name}</span>
                  <span className="block truncate text-sm text-muted-foreground">@{u.username}</span>
                </span>
                {multiple && (
                  <span
                    className={cn(
                      "flex size-5 items-center justify-center rounded-full border",
                      isSelected && "border-primary bg-primary text-primary-foreground",
                    )}
                  >
                    {isSelected && <Check className="size-3.5" />}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
