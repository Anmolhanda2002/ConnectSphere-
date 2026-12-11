"use client";

import { Camera, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/common/user-avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/api-client";
import { emitOrThrow } from "@/lib/chat/actions";
import { uploadFile } from "@/lib/chat/upload";
import { useChatStore } from "@/stores/chat-store";
import type { UserSummary } from "@/types/chat";
import { UserPicker } from "./user-picker";

export async function openPrivateChat(userId: string): Promise<string> {
  const { conversation } = await emitOrThrow("conversation_create", { userId });
  useChatStore.getState().upsertConversation(conversation);
  return conversation.id;
}

export function NewChatDialog({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const start = async (user: UserSummary) => {
    setBusy(true);
    try {
      const id = await openPrivateChat(user.id);
      setOpen(false);
      router.push(`/chat/${id}`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New chat</DialogTitle>
          <DialogDescription>Find someone by name or username.</DialogDescription>
        </DialogHeader>
        <div className={busy ? "pointer-events-none opacity-60" : undefined}>
          <UserPicker selected={[]} onToggle={(u) => void start(u)} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function NewGroupDialog({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"members" | "details">("members");
  const [members, setMembers] = useState<UserSummary[]>([]);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [avatar, setAvatar] = useState<{ id: string; preview: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [creating, setCreating] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const reset = () => {
    setStep("members");
    setMembers([]);
    setName("");
    setDescription("");
    setAvatar(null);
  };

  const toggle = (u: UserSummary) =>
    setMembers((list) => (list.some((m) => m.id === u.id) ? list.filter((m) => m.id !== u.id) : [...list, u]));

  const pickAvatar = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const attachment = await uploadFile(file, { purpose: "group_avatar" });
      setAvatar({ id: attachment.id, preview: URL.createObjectURL(file) });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setUploading(false);
    }
  };

  const create = async () => {
    setCreating(true);
    try {
      const { conversation } = await emitOrThrow("group_create", {
        name: name.trim(),
        description: description.trim() || undefined,
        memberIds: members.map((m) => m.id),
        avatarAttachmentId: avatar?.id,
      });
      useChatStore.getState().upsertConversation(conversation);
      setOpen(false);
      reset();
      router.push(`/chat/${conversation.id}`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{step === "members" ? "Add group members" : "New group"}</DialogTitle>
          <DialogDescription>
            {step === "members" ? "Choose who to invite. You can add more people later." : `${members.length + 1} members`}
          </DialogDescription>
        </DialogHeader>

        {step === "members" ? (
          <UserPicker selected={members} onToggle={toggle} multiple />
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="relative flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent text-accent-foreground hover:opacity-90"
                aria-label="Choose group photo"
              >
                {avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatar.preview} alt="" className="size-full object-cover" />
                ) : uploading ? (
                  <Loader2 className="size-6 animate-spin" />
                ) : (
                  <Camera className="size-6" />
                )}
              </button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => void pickAvatar(e.target.files?.[0])} />
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="group-name">Group name</Label>
                <Input id="group-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="group-description">Description (optional)</Label>
              <Textarea id="group-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} />
            </div>
            <div className="flex -space-x-2">
              {members.slice(0, 8).map((m) => (
                <UserAvatar key={m.id} id={m.id} name={m.name} src={m.avatarUrl} size="sm" className="ring-2 ring-background rounded-full" />
              ))}
            </div>
          </div>
        )}

        <DialogFooter>
          {step === "members" ? (
            <Button onClick={() => setStep("details")} disabled={members.length === 0}>
              Next
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setStep("members")}>
                Back
              </Button>
              <Button onClick={() => void create()} disabled={!name.trim() || creating || uploading}>
                {creating && <Loader2 className="animate-spin" />}
                Create group
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
