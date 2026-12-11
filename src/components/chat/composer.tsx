"use client";

import {
  FileText,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Megaphone,
  Mic,
  Paperclip,
  Pencil,
  Reply,
  Send,
  Smile,
  UserRound,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { UserPicker } from "@/components/conversations/user-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { errorMessage, newId } from "@/lib/api-client";
import { emit, sendMessage } from "@/lib/chat/actions";
import { uploadFile } from "@/lib/chat/upload";
import { formatBytes, KIND_MAX_BYTES, kindForMime } from "@/lib/upload-policy";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import type { AttachmentDTO, AttachmentKind } from "@/types/chat";
import { useChat } from "./chat-context";
import { VoiceRecorder, type Recording } from "./voice-recorder";

const EMOJIS =
  "😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😜 🤪 🤗 🤔 🤨 😐 😏 😒 🙄 😬 😌 😔 😴 😷 🤒 🤯 🥳 😎 🤓 😕 😟 😮 😲 😳 🥺 😢 😭 😱 😤 😡 👍 👎 👏 🙌 🙏 💪 👋 🤝 ✌️ 🤞 👌 👀 🎉 🔥 ✨ 💯 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 ✅ ❌ ⭐ ☕ 🍕 🎂 🎁 📌 📎 🚀".split(" ");

interface DraftAttachment {
  localId: string;
  file: File;
  kind: AttachmentKind;
  progress: number;
  status: "uploading" | "ready" | "error";
  attachment?: AttachmentDTO;
  previewUrl?: string;
  error?: string;
  controller: AbortController;
}

const TYPING_REFRESH_MS = 3_000;
const TYPING_IDLE_MS = 4_000;

export function Composer() {
  const { conversation, isAdmin, canSend } = useChat();
  const conversationId = conversation.id;
  const draft = useChatStore((s) => s.drafts[conversationId] ?? "");
  const setDraft = useChatStore((s) => s.setDraft);
  const replyTo = useChatStore((s) => s.replyTo[conversationId] ?? null);
  const editing = useChatStore((s) => s.editing[conversationId] ?? null);
  const setReplyTo = useChatStore((s) => s.setReplyTo);
  const setEditing = useChatStore((s) => s.setEditing);
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [recording, setRecording] = useState(false);
  const [announcement, setAnnouncement] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const mediaInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);
  const typingState = useRef<{ lastSent: number; idle: ReturnType<typeof setTimeout> | null }>({ lastSent: 0, idle: null });

  // Autosize the textarea.
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [draft]);

  useEffect(() => {
    if (editing) {
      setDraft(conversationId, editing.text);
      textarea.current?.focus();
    }
  }, [editing, conversationId, setDraft]);

  useEffect(() => {
    if (replyTo) textarea.current?.focus();
  }, [replyTo]);

  const stopTyping = useCallback(() => {
    const t = typingState.current;
    if (t.idle) clearTimeout(t.idle);
    t.idle = null;
    if (t.lastSent) {
      t.lastSent = 0;
      void emit("typing_stop", { conversationId });
    }
  }, [conversationId]);

  useEffect(() => stopTyping, [stopTyping]);

  const signalTyping = () => {
    const t = typingState.current;
    const now = Date.now();
    if (now - t.lastSent > TYPING_REFRESH_MS) {
      t.lastSent = now;
      void emit("typing_start", { conversationId });
    }
    if (t.idle) clearTimeout(t.idle);
    t.idle = setTimeout(stopTyping, TYPING_IDLE_MS);
  };

  const addFiles = (files: FileList | File[], forcedKind?: AttachmentKind) => {
    const next: DraftAttachment[] = [];
    for (const file of Array.from(files)) {
      const kind = forcedKind ?? kindForMime(file.type) ?? null;
      if (!kind) {
        toast.error(`${file.name}: this file type isn't supported`);
        continue;
      }
      if (file.size > KIND_MAX_BYTES[kind]) {
        toast.error(`${file.name} is too large (max ${formatBytes(KIND_MAX_BYTES[kind])})`);
        continue;
      }
      const item: DraftAttachment = {
        localId: newId(),
        file,
        kind,
        progress: 0,
        status: "uploading",
        previewUrl: kind === "image" || kind === "video" ? URL.createObjectURL(file) : undefined,
        controller: new AbortController(),
      };
      next.push(item);
      void uploadFile(file, {
        purpose: "message",
        kind,
        signal: item.controller.signal,
        onProgress: (p) => setAttachments((list) => list.map((a) => (a.localId === item.localId ? { ...a, progress: p } : a))),
      })
        .then((attachment) =>
          setAttachments((list) => list.map((a) => (a.localId === item.localId ? { ...a, status: "ready", attachment, progress: 1 } : a))),
        )
        .catch((error: unknown) => {
          if ((error as DOMException).name === "AbortError") return;
          setAttachments((list) =>
            list.map((a) => (a.localId === item.localId ? { ...a, status: "error", error: errorMessage(error) } : a)),
          );
        });
    }
    setAttachments((list) => [...list, ...next].slice(0, 10));
  };

  const removeAttachment = (localId: string) => {
    setAttachments((list) => {
      const item = list.find((a) => a.localId === localId);
      item?.controller.abort();
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
      if (item?.attachment) void fetch(`/api/uploads/${item.attachment.id}`, { method: "DELETE" });
      return list.filter((a) => a.localId !== localId);
    });
  };

  const uploading = attachments.some((a) => a.status === "uploading");
  const ready = attachments.filter((a) => a.status === "ready" && a.attachment);
  const canSubmit = !uploading && (draft.trim().length > 0 || ready.length > 0);

  const submit = async () => {
    if (!canSubmit) return;
    const text = draft.trim();
    stopTyping();

    if (editing) {
      const res = await emit("message_edit", { messageId: editing.id, text });
      if (!res.ok) {
        toast.error(res.error.message);
        return;
      }
      useChatStore.getState().patchMessage(conversationId, editing.id, { text: res.data.message.text, editedAt: res.data.message.editedAt });
      setEditing(conversationId, null);
      setDraft(conversationId, "");
      return;
    }

    setDraft(conversationId, "");
    const sendable = ready.map((a) => a.attachment!);
    setAttachments([]);
    const announce = announcement && conversation.type === "group";
    setAnnouncement(false);

    if (sendable.length === 0) {
      await sendMessage(conversationId, { type: "text", text, announcement: announce || undefined });
      return;
    }
    // Images go together in one album; other files are sent one per message.
    const images = sendable.filter((a) => a.kind === "image");
    const others = sendable.filter((a) => a.kind !== "image");
    let caption = text;
    if (images.length) {
      await sendMessage(conversationId, { type: "image", attachments: images, text: caption || undefined, announcement: announce || undefined });
      caption = "";
    }
    for (const a of others) {
      await sendMessage(conversationId, { type: a.kind, attachments: [a], text: caption || undefined, announcement: announce || undefined });
      caption = "";
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
    if (e.key === "Escape") {
      if (editing) {
        setEditing(conversationId, null);
        setDraft(conversationId, "");
      } else if (replyTo) setReplyTo(conversationId, null);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData.files);
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  };

  const shareLocation = () => {
    if (!navigator.geolocation) {
      toast.error("Location isn't available in this browser");
      return;
    }
    const id = toast.loading("Getting your location…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        toast.dismiss(id);
        void sendMessage(conversationId, {
          type: "location",
          location: { latitude: pos.coords.latitude, longitude: pos.coords.longitude, name: "My location" },
        });
      },
      () => {
        toast.dismiss(id);
        toast.error("Couldn't get your location. Check the permission.");
      },
      { enableHighAccuracy: true, timeout: 15_000 },
    );
  };

  const sendVoice = async (r: Recording) => {
    try {
      const attachment = await uploadFile(r.blob, {
        purpose: "message",
        kind: "voice",
        meta: { durationMs: r.durationMs, waveform: r.waveform },
      });
      await sendMessage(conversationId, { type: "voice", attachments: [attachment] });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setRecording(false);
    }
  };

  if (!canSend) {
    const reason =
      conversation.membership !== "active"
        ? "You can't send messages because you're no longer a member."
        : conversation.blocked
          ? "You can't message this person."
          : conversation.peer?.deleted
            ? "This account no longer exists."
            : "Only admins can send messages in this group.";
    return (
      <div className="border-t bg-composer px-4 py-4 text-center text-sm text-muted-foreground pb-[max(1rem,env(safe-area-inset-bottom))]">
        {reason}
      </div>
    );
  }

  return (
    <div className="border-t bg-composer px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4">
      {(replyTo || editing) && (
        <div className="mb-2 flex items-center gap-3 rounded-xl border-l-4 border-primary bg-muted/70 px-3 py-2">
          {editing ? <Pencil className="size-4 shrink-0 text-primary" /> : <Reply className="size-4 shrink-0 text-primary" />}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-primary">{editing ? "Editing message" : "Replying"}</p>
            <p className="truncate text-sm text-muted-foreground">{(editing ?? replyTo)!.text || "Attachment"}</p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => {
              if (editing) setDraft(conversationId, "");
              setEditing(conversationId, null);
              setReplyTo(conversationId, null);
            }}
            aria-label="Cancel"
          >
            <X />
          </Button>
        </div>
      )}

      {attachments.length > 0 && (
        <div className="mb-2 flex gap-2 overflow-x-auto pb-1">
          {attachments.map((a) => (
            <div key={a.localId} className="relative w-24 shrink-0">
              <div className="relative flex size-24 items-center justify-center overflow-hidden rounded-xl border bg-muted">
                {a.previewUrl && a.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={a.previewUrl} alt="" className="size-full object-cover" />
                ) : a.previewUrl && a.kind === "video" ? (
                  <video src={a.previewUrl} muted className="size-full object-cover" />
                ) : (
                  <FileText className="size-8 text-muted-foreground" />
                )}
                {a.status === "uploading" && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                    <svg viewBox="0 0 36 36" className="size-11 -rotate-90" aria-label={`Uploading ${Math.round(a.progress * 100)}%`}>
                      <circle cx="18" cy="18" r="15" fill="none" stroke="white" strokeOpacity="0.3" strokeWidth="3" />
                      <circle
                        cx="18"
                        cy="18"
                        r="15"
                        fill="none"
                        stroke="white"
                        strokeWidth="3"
                        strokeDasharray={`${a.progress * 94.2} 94.2`}
                        strokeLinecap="round"
                      />
                    </svg>
                  </div>
                )}
                {a.status === "error" && (
                  <div className="absolute inset-0 flex items-center justify-center bg-destructive/80 p-1 text-center text-[10px] text-white" title={a.error}>
                    Upload failed
                  </div>
                )}
              </div>
              <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{a.file.name}</p>
              <button
                type="button"
                onClick={() => removeAttachment(a.localId)}
                className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full border bg-surface shadow-soft hover:bg-muted"
                aria-label={`Remove ${a.file.name}`}
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-end gap-1">
        {recording ? (
          <VoiceRecorder conversationId={conversationId} onCancel={() => setRecording(false)} onDone={sendVoice} />
        ) : (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-lg" aria-label="Attach" disabled={!!editing}>
                  <Paperclip />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-52">
                <DropdownMenuItem onClick={() => mediaInput.current?.click()}>
                  <ImageIcon className="text-avatar-1" /> Photos & videos
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => docInput.current?.click()}>
                  <FileText className="text-avatar-3" /> Document
                </DropdownMenuItem>
                <DropdownMenuItem onClick={shareLocation}>
                  <MapPin className="text-avatar-6" /> Location
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setContactOpen(true)}>
                  <UserRound className="text-avatar-5" /> Contact
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input
              ref={mediaInput}
              type="file"
              accept="image/*,video/*"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={docInput}
              type="file"
              multiple
              hidden
              accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.rtf,.txt,.csv,.md,.zip,audio/*"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />

            <div className="flex min-h-11 flex-1 items-end rounded-2xl border bg-background px-1 focus-within:ring-2 focus-within:ring-ring/40">
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="ghost" size="icon" className="mb-1.5 shrink-0 text-muted-foreground" aria-label="Emoji">
                    <Smile />
                  </Button>
                </PopoverTrigger>
                <PopoverContent side="top" align="start" className="w-[min(92vw,320px)] p-2">
                  <div className="grid grid-cols-8 gap-0.5">
                    {EMOJIS.map((e) => (
                      <button
                        key={e}
                        type="button"
                        onClick={() => {
                          setDraft(conversationId, draft + e);
                          textarea.current?.focus();
                        }}
                        className="flex size-9 items-center justify-center rounded-md text-xl hover:bg-accent"
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
              <textarea
                ref={textarea}
                value={draft}
                rows={1}
                onChange={(e) => {
                  setDraft(conversationId, e.target.value);
                  if (e.target.value) signalTyping();
                  else stopTyping();
                }}
                onKeyDown={onKeyDown}
                onPaste={onPaste}
                onBlur={stopTyping}
                placeholder={attachments.length ? "Add a caption…" : "Write a message"}
                aria-label="Message"
                maxLength={4000}
                className="max-h-[180px] min-h-11 flex-1 resize-none bg-transparent px-1 py-3 text-[15px] leading-5 outline-none placeholder:text-muted-foreground"
              />
              {isAdmin && conversation.type === "group" && !editing && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={cn("mb-1.5 shrink-0 text-muted-foreground", announcement && "bg-accent text-primary")}
                      onClick={() => setAnnouncement((a) => !a)}
                      aria-pressed={announcement}
                      aria-label="Send as announcement"
                    >
                      <Megaphone />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Send as announcement (notifies everyone)</TooltipContent>
                </Tooltip>
              )}
            </div>

            {canSubmit || editing ? (
              <Button size="icon-lg" className="size-11 shrink-0 rounded-full" onClick={() => void submit()} disabled={!canSubmit} aria-label={editing ? "Save edit" : "Send"}>
                {uploading ? <Loader2 className="animate-spin" /> : <Send />}
              </Button>
            ) : (
              <Button
                size="icon-lg"
                className="size-11 shrink-0 rounded-full"
                onClick={() => setRecording(true)}
                disabled={uploading || typeof MediaRecorder === "undefined"}
                aria-label="Record voice message"
              >
                <Mic />
              </Button>
            )}
          </>
        )}
      </div>

      <Dialog open={contactOpen} onOpenChange={setContactOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Share a contact</DialogTitle>
            <DialogDescription>They&apos;ll be able to message the person you share.</DialogDescription>
          </DialogHeader>
          <UserPicker
            selected={[]}
            onToggle={(u) => {
              setContactOpen(false);
              void sendMessage(conversationId, { type: "contact", contact: { userId: u.id, name: u.name } });
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
