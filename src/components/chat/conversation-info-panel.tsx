"use client";

import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Ban,
  Bell,
  BellOff,
  Camera,
  Copy,
  Crown,
  FileText,
  Flag,
  Link2,
  Loader2,
  LogOut,
  MoreVertical,
  Pencil,
  Pin,
  Search,
  Shield,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/common/user-avatar";
import { UserPicker } from "@/components/conversations/user-picker";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useConversationDetail } from "@/hooks/use-conversation-detail";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api, errorMessage } from "@/lib/api-client";
import { emit, emitOrThrow } from "@/lib/chat/actions";
import { uploadFile } from "@/lib/chat/upload";
import { formatListTime, formatLastSeen } from "@/lib/format";
import { formatBytes } from "@/lib/upload-policy";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import type { MemberDTO, MessageDTO, UserProfile } from "@/types/chat";
import { useChat } from "./chat-context";

type Panel = "info" | "search";

export function ConversationInfoPanel({ mode, onClose }: { mode: Panel; onClose: () => void }) {
  return (
    <aside className="flex h-full w-full flex-col border-l bg-surface xl:w-[380px]">
      <div className="flex h-16 shrink-0 items-center gap-2 border-b px-4">
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close panel">
          <X />
        </Button>
        <h2 className="font-semibold">{mode === "search" ? "Search messages" : "Info"}</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{mode === "search" ? <SearchPanel onPick={onClose} /> : <InfoPanel />}</div>
    </aside>
  );
}

function SearchPanel({ onPick }: { onPick: () => void }) {
  const { conversation, userById } = useChat();
  const focus = useChatStore((s) => s.focus);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const debounced = useDebouncedValue(q.trim(), 300);
  const { data, isFetching } = useQuery({
    queryKey: ["conversation-search", conversation.id, debounced, type],
    queryFn: () =>
      api.get<{ messages: MessageDTO[] }>(
        `/api/search?scope=messages&conversationId=${conversation.id}&q=${encodeURIComponent(debounced)}${type ? `&type=${type}` : ""}`,
      ),
    enabled: debounced.length >= 2 || !!type,
  });
  return (
    <div className="space-y-3 p-4">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search this chat" className="h-10 pl-9" autoFocus />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[
          ["", "All"],
          ["media", "Photos & videos"],
          ["files", "Files"],
          ["links", "Links"],
          ["audio", "Audio"],
        ].map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setType(value!)}
            className={cn("rounded-full border px-3 py-1 text-xs", type === value ? "border-primary bg-accent text-primary" : "hover:bg-muted")}
          >
            {label}
          </button>
        ))}
      </div>
      {isFetching && <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" />}
      <ul className="-mx-2">
        {data?.messages.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              onClick={() => {
                focus(conversation.id, m.seq);
                if (window.innerWidth < 1280) onPick();
              }}
              className="w-full rounded-lg px-2 py-2 text-left hover:bg-accent"
            >
              <span className="flex justify-between text-xs text-muted-foreground">
                <span>{userById(m.senderId)?.name ?? "Unknown"}</span>
                <span>{formatListTime(m.createdAt)}</span>
              </span>
              <span className="line-clamp-2 text-sm">{m.text || m.attachments[0]?.fileName || m.type}</span>
            </button>
          </li>
        ))}
        {data && data.messages.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted-foreground">No messages found</li>}
      </ul>
    </div>
  );
}

function Row({ icon: Icon, children, onClick, danger }: { icon: typeof Bell; children: ReactNode; onClick?: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-accent", danger && "text-destructive")}
    >
      <Icon className="size-4" />
      {children}
    </button>
  );
}

function InfoPanel() {
  const { conversation, meId, isAdmin } = useChat();
  const detail = useConversationDetail(conversation.id);
  const presence = useChatStore((s) => (conversation.peer ? s.presence[conversation.peer.id] : undefined));
  const profile = useQuery({
    queryKey: ["user", conversation.peer?.id],
    queryFn: async () => (await api.get<{ user: UserProfile }>(`/api/users/${conversation.peer!.id}`)).user,
    enabled: conversation.type === "private" && !!conversation.peer,
  });
  const queryClient = useQueryClient();
  const router = useRouter();
  const [confirm, setConfirm] = useState<null | "leave" | "block">(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const muted = !!conversation.mutedUntil && new Date(conversation.mutedUntil) > new Date();
  const group = conversation.group;
  const active = conversation.membership === "active";
  const canEditInfo = active && (isAdmin || group?.settings.editInfoPolicy === "all");
  const canAddMembers = active && (isAdmin || group?.settings.addMembersPolicy === "all");

  const mute = async (hours: number | null) => {
    const until = hours === null ? null : new Date(Date.now() + hours * 3_600_000).toISOString();
    const res = await emit("conversation_mute", { conversationId: conversation.id, until });
    if (!res.ok) toast.error(res.error.message);
    else useChatStore.getState().patchConversation(conversation.id, { mutedUntil: until });
  };

  const toggleBlock = async () => {
    const peer = conversation.peer!;
    try {
      if (profile.data?.isBlocked) await api.delete(`/api/blocks/${peer.id}`);
      else await api.post("/api/blocks", { userId: peer.id });
      void profile.refetch();
      toast.success(profile.data?.isBlocked ? `Unblocked ${peer.name}` : `Blocked ${peer.name}`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const toggleContact = async () => {
    const peer = conversation.peer!;
    try {
      if (profile.data?.isContact) await api.delete(`/api/contacts/${peer.id}`);
      else await api.post("/api/contacts", { userId: peer.id });
      void profile.refetch();
      void queryClient.invalidateQueries({ queryKey: ["contacts"] });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const leave = async () => {
    try {
      await emitOrThrow("group_leave", { conversationId: conversation.id });
      toast.success("You left the group");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const inviteLink = group?.inviteCode ? `${window.location.origin}/groups/join/${group.inviteCode}` : null;

  return (
    <div className="pb-8">
      <div className="flex flex-col items-center gap-3 px-6 pt-6 pb-4 text-center">
        <UserAvatar
          id={conversation.peer?.id ?? conversation.id}
          name={conversation.title}
          src={conversation.avatarUrl}
          group={conversation.type === "group"}
          size="2xl"
        />
        <div>
          <h3 className="text-lg font-semibold">{conversation.title}</h3>
          {conversation.peer && !conversation.peer.deleted && (
            <p className="text-sm text-muted-foreground">
              @{conversation.peer.username}
              {presence?.online ? " · online" : presence?.lastSeenAt ? ` · ${formatLastSeen(presence.lastSeenAt)}` : ""}
            </p>
          )}
          {group && <p className="text-sm text-muted-foreground">Group · {group.memberCount} members</p>}
        </div>
        {profile.data?.statusMessage && <p className="text-sm italic">“{profile.data.statusMessage}”</p>}
        {(profile.data?.bio || group?.description) && (
          <p className="text-sm whitespace-pre-wrap text-muted-foreground">{profile.data?.bio || group?.description}</p>
        )}
        {canEditInfo && (
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            <Pencil /> Edit group
          </Button>
        )}
      </div>

      <div className="border-y py-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-accent">
              {muted ? <BellOff className="size-4" /> : <Bell className="size-4" />}
              <span className="flex-1">{muted ? `Muted until ${new Date(conversation.mutedUntil!).toLocaleString()}` : "Mute notifications"}</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {muted && <DropdownMenuItem onClick={() => void mute(null)}>Unmute</DropdownMenuItem>}
            <DropdownMenuItem onClick={() => void mute(8)}>For 8 hours</DropdownMenuItem>
            <DropdownMenuItem onClick={() => void mute(24 * 7)}>For 1 week</DropdownMenuItem>
            <DropdownMenuItem onClick={() => void mute(24 * 365 * 10)}>Always</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {conversation.type === "private" && conversation.peer && !conversation.peer.deleted && (
          <Row icon={UserPlus} onClick={() => void toggleContact()}>
            {profile.data?.isContact ? "Remove from contacts" : "Add to contacts"}
          </Row>
        )}
      </div>

      {group && isAdmin && active && <GroupAdminSection inviteLink={inviteLink} />}

      <Tabs defaultValue={group ? "members" : "media"} className="mt-2 px-2">
        <TabsList className="grid w-full" style={{ gridTemplateColumns: `repeat(${group ? 5 : 4}, minmax(0, 1fr))` }}>
          {group && <TabsTrigger value="members">Members</TabsTrigger>}
          <TabsTrigger value="media">Media</TabsTrigger>
          <TabsTrigger value="files">Files</TabsTrigger>
          <TabsTrigger value="links">Links</TabsTrigger>
          <TabsTrigger value="pinned">Pinned</TabsTrigger>
        </TabsList>
        {group && (
          <TabsContent value="members" className="space-y-1">
            {canAddMembers && (
              <button type="button" onClick={() => setAddOpen(true)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-sm font-medium text-primary hover:bg-accent">
                <span className="flex size-10 items-center justify-center rounded-full bg-accent">
                  <UserPlus className="size-4" />
                </span>
                Add members
              </button>
            )}
            {detail.data?.members.map((m) => <MemberRow key={m.user.id} member={m} meId={meId} />)}
          </TabsContent>
        )}
        <TabsContent value="media">
          <SharedList kind="media" />
        </TabsContent>
        <TabsContent value="files">
          <SharedList kind="files" />
        </TabsContent>
        <TabsContent value="links">
          <SharedList kind="links" />
        </TabsContent>
        <TabsContent value="pinned">
          <PinnedList />
        </TabsContent>
      </Tabs>

      <div className="mt-4 border-t py-1">
        {conversation.type === "private" && conversation.peer && !conversation.peer.deleted && (
          <>
            <Row icon={Ban} danger onClick={() => (profile.data?.isBlocked ? void toggleBlock() : setConfirm("block"))}>
              {profile.data?.isBlocked ? `Unblock ${conversation.peer.name}` : `Block ${conversation.peer.name}`}
            </Row>
            <Row icon={Flag} danger onClick={() => setReportOpen(true)}>
              Report {conversation.peer.name}
            </Row>
          </>
        )}
        {group && active && (
          <Row icon={LogOut} danger onClick={() => setConfirm("leave")}>
            Leave group
          </Row>
        )}
      </div>

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "leave" ? "Leave this group?" : `Block ${conversation.peer?.name}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "leave"
                ? "You'll stop receiving messages. You can still read the history up to now."
                : "They won't be able to message or call you, or see when you're online. They won't be notified."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => void (confirm === "leave" ? leave() : toggleBlock())}
            >
              {confirm === "leave" ? "Leave" : "Block"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {conversation.peer && <ReportDialog open={reportOpen} onOpenChange={setReportOpen} userId={conversation.peer.id} name={conversation.peer.name} />}
      {group && <EditGroupDialog open={editOpen} onOpenChange={setEditOpen} />}
      {group && (
        <AddMembersDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          existing={detail.data?.members.map((m) => m.user.id) ?? []}
          onAdded={() => router.refresh()}
        />
      )}
    </div>
  );
}

function GroupAdminSection({ inviteLink }: { inviteLink: string | null }) {
  const { conversation } = useChat();
  const settings = conversation.group!.settings;
  const update = async (patch: Partial<typeof settings>) => {
    const res = await emit("group_update", { conversationId: conversation.id, settings: patch });
    if (!res.ok) toast.error(res.error.message);
  };
  const link = async (action: "create" | "revoke") => {
    const res = await emit("group_invite_link", { conversationId: conversation.id, action });
    if (!res.ok) toast.error(res.error.message);
    else if (action === "create") toast.success("Invite link ready");
  };
  return (
    <div className="space-y-3 border-b px-4 py-4">
      <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Group settings</p>
      {[
        ["sendPolicy", "Only admins can send messages"],
        ["editInfoPolicy", "Only admins can edit group info and pins"],
        ["addMembersPolicy", "Only admins can add members"],
      ].map(([key, label]) => (
        <label key={key} className="flex items-center justify-between gap-3 text-sm">
          {label}
          <Switch
            checked={settings[key as keyof typeof settings] === "admins"}
            onCheckedChange={(v) => void update({ [key as string]: v ? "admins" : "all" })}
          />
        </label>
      ))}
      <div className="space-y-2 pt-2">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Link2 className="size-4" /> Invite link
        </p>
        {inviteLink ? (
          <div className="flex gap-2">
            <Input value={inviteLink} readOnly className="h-9 text-xs" />
            <Button
              variant="outline"
              size="icon"
              className="size-9"
              onClick={() => void navigator.clipboard.writeText(inviteLink).then(() => toast.success("Link copied"))}
              aria-label="Copy invite link"
            >
              <Copy />
            </Button>
            <Button variant="ghost" size="sm" className="h-9" onClick={() => void link("revoke")}>
              Revoke
            </Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" onClick={() => void link("create")}>
            Create invite link
          </Button>
        )}
      </div>
    </div>
  );
}

function MemberRow({ member, meId }: { member: MemberDTO; meId: string }) {
  const { conversation, isAdmin } = useChat();
  const myRole = conversation.group?.myRole;
  const isMe = member.user.id === meId;
  const online = useChatStore((s) => s.presence[member.user.id]?.online);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
  const cid = conversation.id;
  const canManage = isAdmin && !isMe && member.role !== "owner" && conversation.membership === "active";

  return (
    <div className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-accent/60">
      <UserAvatar id={member.user.id} name={member.user.name} src={member.user.avatarUrl} online={online} size="md" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{isMe ? "You" : member.user.name}</p>
        <p className="truncate text-xs text-muted-foreground">@{member.user.username}</p>
      </div>
      {member.role !== "member" && (
        <Badge variant={member.role === "owner" ? "default" : "secondary"} className="gap-1">
          {member.role === "owner" ? <Crown className="size-3" /> : <Shield className="size-3" />}
          {member.role === "owner" ? "Owner" : "Admin"}
        </Badge>
      )}
      {canManage && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Manage ${member.user.name}`}>
              <MoreVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {member.role === "member" ? (
              <DropdownMenuItem onClick={() => void act(() => emitOrThrow("group_set_role", { conversationId: cid, userId: member.user.id, role: "admin" }))}>
                <Shield /> Make admin
              </DropdownMenuItem>
            ) : (
              myRole === "owner" && (
                <DropdownMenuItem onClick={() => void act(() => emitOrThrow("group_set_role", { conversationId: cid, userId: member.user.id, role: "member" }))}>
                  <Shield /> Dismiss as admin
                </DropdownMenuItem>
              )
            )}
            {myRole === "owner" && (
              <DropdownMenuItem onClick={() => void act(() => emitOrThrow("group_transfer_ownership", { conversationId: cid, userId: member.user.id }))}>
                <Crown /> Transfer ownership
              </DropdownMenuItem>
            )}
            {(member.role === "member" || myRole === "owner") && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => void act(() => emitOrThrow("group_remove_member", { conversationId: cid, userId: member.user.id }))}
                >
                  <UserMinus /> Remove from group
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function SharedList({ kind }: { kind: "media" | "files" | "links" }) {
  const { conversation } = useChat();
  const focus = useChatStore((s) => s.focus);
  const query = useInfiniteQuery({
    queryKey: ["media", conversation.id, kind],
    queryFn: ({ pageParam }) =>
      api.get<{ messages: MessageDTO[]; nextCursor: number | null }>(
        `/api/conversations/${conversation.id}/media?kind=${kind}${pageParam ? `&before=${pageParam}` : ""}`,
      ),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const messages = query.data?.pages.flatMap((p) => p.messages) ?? [];
  if (query.isLoading) return <Loader2 className="mx-auto my-6 size-5 animate-spin text-muted-foreground" />;
  if (messages.length === 0) return <p className="py-8 text-center text-sm text-muted-foreground">Nothing shared yet</p>;

  return (
    <div>
      {kind === "media" ? (
        <div className="grid grid-cols-3 gap-1">
          {messages.flatMap((m) =>
            m.attachments.map((a) => (
              <button key={a.id} type="button" onClick={() => focus(conversation.id, m.seq)} className="aspect-square overflow-hidden rounded-md bg-muted">
                {a.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.thumbnailUrl ?? a.url} alt={a.fileName} loading="lazy" className="size-full object-cover" />
                ) : (
                  <video src={`${a.url}#t=0.1`} preload="metadata" muted className="size-full object-cover" />
                )}
              </button>
            )),
          )}
        </div>
      ) : (
        <ul className="space-y-1">
          {messages.map((m) => (
            <li key={m.id}>
              {kind === "files" ? (
                m.attachments.map((a) => (
                  <a key={a.id} href={`${a.url}?variant=download`} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-accent">
                    <FileText className="size-8 shrink-0 text-primary" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{a.fileName}</span>
                      <span className="text-xs text-muted-foreground">
                        {formatBytes(a.size)} · {formatListTime(m.createdAt)}
                      </span>
                    </span>
                  </a>
                ))
              ) : (
                <button type="button" onClick={() => focus(conversation.id, m.seq)} className="w-full rounded-lg px-2 py-2 text-left text-sm hover:bg-accent">
                  <span className="line-clamp-2 break-all text-primary">{m.text}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <Button variant="ghost" className="mt-2 w-full" onClick={() => void query.fetchNextPage()}>
          Load more
        </Button>
      )}
    </div>
  );
}

function PinnedList() {
  const { conversation, userById } = useChat();
  const focus = useChatStore((s) => s.focus);
  const { data, isLoading } = useQuery({
    queryKey: ["pinned", conversation.id],
    queryFn: () => api.get<{ messages: MessageDTO[] }>(`/api/conversations/${conversation.id}/pinned`),
  });
  if (isLoading) return <Loader2 className="mx-auto my-6 size-5 animate-spin text-muted-foreground" />;
  if (!data?.messages.length) return <p className="py-8 text-center text-sm text-muted-foreground">No pinned messages</p>;
  return (
    <ul className="space-y-1">
      {data.messages.map((m) => (
        <li key={m.id}>
          <button type="button" onClick={() => focus(conversation.id, m.seq)} className="flex w-full gap-2 rounded-lg px-2 py-2 text-left hover:bg-accent">
            <Pin className="mt-0.5 size-4 shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="block text-xs text-muted-foreground">{userById(m.senderId)?.name ?? "Unknown"}</span>
              <span className="line-clamp-2 text-sm">{m.text || m.attachments[0]?.fileName || m.type}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ReportDialog({ open, onOpenChange, userId, name }: { open: boolean; onOpenChange: (o: boolean) => void; userId: string; name: string }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await api.post("/api/reports", { userId, reason });
      toast.success("Thanks — our team will review this report.");
      onOpenChange(false);
      setReason("");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Report {name}</DialogTitle>
          <DialogDescription>Tell us what happened. They won&apos;t know you reported them.</DialogDescription>
        </DialogHeader>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} maxLength={1000} placeholder="Spam, harassment, impersonation…" />
        <DialogFooter>
          <Button onClick={() => void submit()} disabled={reason.trim().length < 3 || busy}>
            {busy && <Loader2 className="animate-spin" />}
            Send report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditGroupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { conversation } = useChat();
  const group = conversation.group!;
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description);
  const [avatar, setAvatar] = useState<{ id: string; preview: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const save = async () => {
    setBusy(true);
    const res = await emit("group_update", {
      conversationId: conversation.id,
      ...(name.trim() !== group.name ? { name: name.trim() } : {}),
      ...(description !== group.description ? { description } : {}),
      ...(avatar ? { avatarAttachmentId: avatar.id } : {}),
    });
    setBusy(false);
    if (!res.ok) toast.error(res.error.message);
    else onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit group</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex justify-center">
            <button type="button" onClick={() => fileRef.current?.click()} className="relative rounded-full" aria-label="Change group photo">
              {avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatar.preview} alt="" className="size-24 rounded-full object-cover" />
              ) : (
                <UserAvatar id={conversation.id} name={group.name} src={group.avatarUrl} group size="2xl" />
              )}
              <span className="absolute right-0 bottom-0 flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
                <Camera className="size-4" />
              </span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                try {
                  const a = await uploadFile(file, { purpose: "group_avatar" });
                  setAvatar({ id: a.id, preview: URL.createObjectURL(file) });
                } catch (error) {
                  toast.error(errorMessage(error));
                }
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-group-name">Name</Label>
            <Input id="edit-group-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-group-description">Description</Label>
            <Textarea id="edit-group-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => void save()} disabled={!name.trim() || busy}>
            {busy && <Loader2 className="animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddMembersDialog({
  open,
  onOpenChange,
  existing,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  existing: string[];
  onAdded: () => void;
}) {
  const { conversation } = useChat();
  const [selected, setSelected] = useState<{ id: string; name: string; username: string; avatarUrl: string | null }[]>([]);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try {
      const { added } = await emitOrThrow("group_add_members", { conversationId: conversation.id, userIds: selected.map((s) => s.id) });
      toast.success(added.length ? `Added ${added.length} member${added.length > 1 ? "s" : ""}` : "They're already members");
      setSelected([]);
      onOpenChange(false);
      onAdded();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add members</DialogTitle>
        </DialogHeader>
        <UserPicker
          multiple
          selected={selected}
          excludeIds={existing}
          onToggle={(u) => setSelected((s) => (s.some((x) => x.id === u.id) ? s.filter((x) => x.id !== u.id) : [...s, u]))}
        />
        <DialogFooter>
          <Button onClick={() => void add()} disabled={selected.length === 0 || busy}>
            {busy && <Loader2 className="animate-spin" />}
            Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
