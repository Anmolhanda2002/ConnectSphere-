import type { AttachmentKind } from "@/types/chat";

/**
 * Upload rules shared by the browser (early feedback) and the server
 * (enforcement). The server additionally inspects file signatures.
 */

const MB = 1024 * 1024;

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"] as const;
export const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"] as const;
export const AUDIO_TYPES = [
  "audio/mpeg",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/webm",
  "audio/flac",
] as const;
export const VOICE_TYPES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/x-m4a"] as const;
export const DOCUMENT_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/rtf",
  "application/zip",
  "text/plain",
  "text/csv",
  "text/markdown",
] as const;

export const KIND_TYPES: Record<AttachmentKind, readonly string[]> = {
  image: IMAGE_TYPES,
  video: VIDEO_TYPES,
  audio: AUDIO_TYPES,
  voice: VOICE_TYPES,
  document: DOCUMENT_TYPES,
};

export const KIND_MAX_BYTES: Record<AttachmentKind, number> = {
  image: 20 * MB,
  video: 100 * MB,
  audio: 50 * MB,
  voice: 20 * MB,
  document: 100 * MB,
};

export const AVATAR_MAX_BYTES = 10 * MB;

/** Strips the parameters from a MIME type ("audio/webm;codecs=opus" → "audio/webm"). */
export function baseMime(mime: string): string {
  return mime.split(";")[0]!.trim().toLowerCase();
}

/** Picks the attachment kind for a file the user selected (voice notes are chosen explicitly). */
export function kindForMime(mime: string): AttachmentKind | null {
  const m = baseMime(mime);
  if ((IMAGE_TYPES as readonly string[]).includes(m)) return "image";
  if ((VIDEO_TYPES as readonly string[]).includes(m)) return "video";
  if ((AUDIO_TYPES as readonly string[]).includes(m)) return "audio";
  if ((DOCUMENT_TYPES as readonly string[]).includes(m)) return "document";
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  if (bytes < 1024 * MB) return `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`;
  return `${(bytes / (1024 * MB)).toFixed(1)} GB`;
}
