import { api } from "@/lib/api-client";
import { kindForMime } from "@/lib/upload-policy";
import type { AttachmentDTO, AttachmentKind } from "@/types/chat";

export interface UploadOptions {
  purpose: "message" | "avatar" | "group_avatar";
  kind?: AttachmentKind;
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  /** Extra metadata measured in the browser (media duration, voice waveform…). */
  meta?: { durationMs?: number; width?: number; height?: number; waveform?: number[] };
}

interface UploadTicket {
  attachmentId: string;
  upload: { url: string; method: "PUT"; headers: Record<string, string> };
}

function put(url: string, file: Blob, headers: Record<string, string>, onProgress?: (f: number) => void, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)));
    xhr.onerror = () => reject(new Error("Network error while uploading"));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

/** Reads duration and dimensions of audio/video files before upload. */
export function probeMedia(file: Blob, kind: AttachmentKind): Promise<{ durationMs?: number; width?: number; height?: number }> {
  if (kind !== "video" && kind !== "audio" && kind !== "voice") return Promise.resolve({});
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(kind === "video" ? "video" : "audio");
    const done = (value: { durationMs?: number; width?: number; height?: number }) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () => {
      const duration = Number.isFinite(el.duration) ? Math.round(el.duration * 1000) : undefined;
      const video = el as HTMLVideoElement;
      done({ durationMs: duration, width: video.videoWidth || undefined, height: video.videoHeight || undefined });
    };
    el.onerror = () => done({});
    setTimeout(() => done({}), 5_000);
    el.src = url;
  });
}

/**
 * Upload flow: ask the API for a pre-signed URL (server validates type and
 * size), PUT the bytes straight to object storage with progress, then ask
 * the API to verify the stored object. Large files never pass through
 * Socket.IO or the application server.
 */
export async function uploadFile(file: File | Blob, options: UploadOptions): Promise<AttachmentDTO> {
  const mimeType = file.type || "application/octet-stream";
  const kind = options.kind ?? kindForMime(mimeType) ?? "document";
  const fileName = file instanceof File ? file.name : `recording.${mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm"}`;
  const ticket = await api.post<UploadTicket>("/api/uploads", {
    fileName,
    mimeType,
    size: file.size,
    purpose: options.purpose,
    kind: options.purpose === "message" ? kind : undefined,
  });
  await put(ticket.upload.url, file, ticket.upload.headers, options.onProgress, options.signal);
  const measured = options.purpose === "message" ? await probeMedia(file, kind) : {};
  const { attachment } = await api.post<{ attachment: AttachmentDTO }>(`/api/uploads/${ticket.attachmentId}/complete`, {
    ...measured,
    ...options.meta,
  });
  return attachment;
}
