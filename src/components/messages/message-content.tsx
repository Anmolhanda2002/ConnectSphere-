"use client";

import { Download, FileArchive, FileSpreadsheet, FileText, FileType, MapPin, MessageCircle, Play, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { openPrivateChat } from "@/components/conversations/new-chat-dialogs";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { errorMessage } from "@/lib/api-client";
import { formatDuration, linkify } from "@/lib/format";
import { formatBytes } from "@/lib/upload-policy";
import { cn } from "@/lib/utils";
import type { AttachmentDTO, MessageDTO } from "@/types/chat";
import { VoicePlayer } from "./voice-player";

export function RichText({ text, outgoing }: { text: string; outgoing: boolean }) {
  return (
    <p className="text-[15px] leading-relaxed break-words whitespace-pre-wrap">
      {linkify(text).map((part, i) =>
        part.type === "link" ? (
          <a
            key={i}
            href={part.value}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className={cn("underline underline-offset-2", outgoing ? "text-primary-foreground" : "text-primary")}
          >
            {part.value}
          </a>
        ) : (
          <span key={i}>{part.value}</span>
        ),
      )}
    </p>
  );
}

function FileIcon({ a }: { a: AttachmentDTO }) {
  if (a.mimeType === "application/pdf") return <FileType className="size-5" />;
  if (a.mimeType.includes("sheet") || a.mimeType.includes("excel") || a.mimeType === "text/csv") return <FileSpreadsheet className="size-5" />;
  if (a.mimeType.includes("zip")) return <FileArchive className="size-5" />;
  return <FileText className="size-5" />;
}

function ImageGrid({ attachments }: { attachments: AttachmentDTO[] }) {
  const [viewing, setViewing] = useState<AttachmentDTO | null>(null);
  const single = attachments.length === 1;
  return (
    <>
      <div className={cn("grid gap-1 overflow-hidden rounded-xl", single ? "grid-cols-1" : "grid-cols-2")}>
        {attachments.slice(0, 4).map((a, i) => {
          const ratio = a.width && a.height ? a.width / a.height : 4 / 3;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => setViewing(a)}
              className="relative block overflow-hidden bg-muted"
              style={single ? { aspectRatio: `${Math.min(Math.max(ratio, 0.6), 1.9)}` } : { aspectRatio: "1" }}
              aria-label={`Open image ${a.fileName}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.thumbnailUrl ?? a.url} alt={a.fileName} loading="lazy" className="size-full object-cover" />
              {i === 3 && attachments.length > 4 && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/50 text-2xl font-semibold text-white">
                  +{attachments.length - 4}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-w-[min(96vw,1100px)] border-0 bg-transparent p-0 shadow-none" showCloseButton>
          <DialogTitle className="sr-only">{viewing?.fileName}</DialogTitle>
          {viewing && (
            <div className="flex flex-col items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={viewing.url} alt={viewing.fileName} className="max-h-[80vh] w-auto rounded-xl object-contain" />
              <div className="flex gap-2">
                {attachments.length > 1 &&
                  attachments.map((a) => (
                    <button key={a.id} type="button" onClick={() => setViewing(a)} className={cn("size-12 overflow-hidden rounded-md ring-2", a.id === viewing.id ? "ring-primary" : "ring-transparent")}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={a.thumbnailUrl ?? a.url} alt="" className="size-full object-cover" />
                    </button>
                  ))}
                <Button asChild variant="secondary" size="sm">
                  <a href={`${viewing.url}?variant=download`}>
                    <Download /> Download
                  </a>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function VideoAttachment({ a }: { a: AttachmentDTO }) {
  const [playing, setPlaying] = useState(false);
  const ratio = a.width && a.height ? a.width / a.height : 16 / 9;
  return (
    <div className="overflow-hidden rounded-xl bg-black" style={{ aspectRatio: `${Math.min(Math.max(ratio, 0.56), 1.9)}` }}>
      {playing ? (
        <video src={a.url} controls autoPlay playsInline className="size-full" />
      ) : (
        <button type="button" onClick={() => setPlaying(true)} className="relative size-full" aria-label={`Play video ${a.fileName}`}>
          <video src={`${a.url}#t=0.1`} preload="metadata" muted playsInline className="pointer-events-none size-full object-cover" />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex size-14 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur">
              <Play className="ml-1 size-6 fill-current" />
            </span>
          </span>
          {a.durationMs && (
            <span className="absolute bottom-2 left-2 rounded bg-black/60 px-1.5 py-0.5 text-xs text-white">
              {formatDuration(a.durationMs / 1000)}
            </span>
          )}
        </button>
      )}
    </div>
  );
}

function DocumentAttachment({ a, outgoing }: { a: AttachmentDTO; outgoing: boolean }) {
  return (
    <a
      href={a.mimeType === "application/pdf" ? a.url : `${a.url}?variant=download`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "flex w-[min(300px,62vw)] items-center gap-3 rounded-xl p-2.5 transition-colors",
        outgoing ? "bg-primary-foreground/15 hover:bg-primary-foreground/20" : "bg-muted hover:bg-muted/70",
      )}
    >
      <span
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-lg",
          outgoing ? "bg-primary-foreground/20" : "bg-primary/10 text-primary",
        )}
      >
        <FileIcon a={a} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{a.fileName}</span>
        <span className={cn("text-xs", outgoing ? "text-primary-foreground/75" : "text-muted-foreground")}>
          {formatBytes(a.size)} · {a.fileName.split(".").pop()?.toUpperCase()}
        </span>
      </span>
      <Download className="size-4 shrink-0 opacity-70" />
    </a>
  );
}

function LocationCard({ m, outgoing }: { m: MessageDTO; outgoing: boolean }) {
  const loc = m.location!;
  const href = `https://www.openstreetmap.org/?mlat=${loc.latitude}&mlon=${loc.longitude}#map=16/${loc.latitude}/${loc.longitude}`;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="block w-[min(280px,62vw)]">
      <div
        className={cn(
          "relative flex h-32 items-center justify-center overflow-hidden rounded-xl",
          outgoing ? "bg-primary-foreground/15" : "bg-muted",
        )}
      >
        <div
          aria-hidden
          className="absolute inset-0 opacity-30"
          style={{
            backgroundImage:
              "linear-gradient(currentColor 1px, transparent 1px), linear-gradient(90deg, currentColor 1px, transparent 1px)",
            backgroundSize: "22px 22px",
          }}
        />
        <MapPin className="relative size-9 fill-destructive text-destructive drop-shadow" />
      </div>
      <p className="mt-1.5 text-sm font-medium">{loc.name || "Shared location"}</p>
      <p className={cn("text-xs", outgoing ? "text-primary-foreground/75" : "text-muted-foreground")}>
        {loc.latitude.toFixed(5)}, {loc.longitude.toFixed(5)} · Open in map
      </p>
    </a>
  );
}

function ContactCard({ m, outgoing }: { m: MessageDTO; outgoing: boolean }) {
  const contact = m.contact!;
  const router = useRouter();
  const message = async () => {
    if (!contact.userId) return;
    try {
      router.push(`/chat/${await openPrivateChat(contact.userId)}`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
  return (
    <div className="w-[min(260px,60vw)]">
      <div className="flex items-center gap-3 py-1">
        <span className={cn("flex size-10 items-center justify-center rounded-full", outgoing ? "bg-primary-foreground/20" : "bg-primary/10 text-primary")}>
          <UserRound className="size-5" />
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium">{contact.name}</span>
          {contact.phone && <span className={cn("text-sm", outgoing ? "text-primary-foreground/80" : "text-muted-foreground")}>{contact.phone}</span>}
        </span>
      </div>
      {contact.userId && (
        <button
          type="button"
          onClick={() => void message()}
          className={cn("mt-1 flex w-full items-center justify-center gap-1.5 border-t pt-2 text-sm font-medium", outgoing ? "border-primary-foreground/20" : "border-border text-primary")}
        >
          <MessageCircle className="size-4" /> Message
        </button>
      )}
    </div>
  );
}

/** Renders the body of a message according to its type. */
export function MessageContent({ m, outgoing }: { m: MessageDTO; outgoing: boolean }) {
  const images = m.attachments.filter((a) => a.kind === "image");
  return (
    <div className="space-y-1.5">
      {m.type === "image" && images.length > 0 && <ImageGrid attachments={images} />}
      {m.type === "video" && m.attachments.map((a) => <VideoAttachment key={a.id} a={a} />)}
      {(m.type === "voice" || m.type === "audio") &&
        m.attachments.map((a) =>
          m.type === "voice" ? (
            <VoicePlayer key={a.id} src={a.url} durationMs={a.durationMs} waveform={a.waveform} outgoing={outgoing} />
          ) : (
            <div key={a.id} className="space-y-1">
              <p className="truncate text-sm font-medium">{a.fileName}</p>
              <VoicePlayer src={a.url} durationMs={a.durationMs} waveform={[]} outgoing={outgoing} />
            </div>
          ),
        )}
      {m.type === "document" && m.attachments.map((a) => <DocumentAttachment key={a.id} a={a} outgoing={outgoing} />)}
      {m.type === "location" && m.location && <LocationCard m={m} outgoing={outgoing} />}
      {m.type === "contact" && m.contact && <ContactCard m={m} outgoing={outgoing} />}
      {m.text && <RichText text={m.text} outgoing={outgoing} />}
    </div>
  );
}
