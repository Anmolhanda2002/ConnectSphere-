import { Types } from "mongoose";
import { getLogger } from "@/lib/logger";
import { AVATAR_MAX_BYTES, baseMime, IMAGE_TYPES, KIND_MAX_BYTES, KIND_TYPES, kindForMime } from "@/lib/upload-policy";
import { getEnv } from "@/server/config/env";
import { oid, toAttachmentDTO } from "@/server/dto";
import { AppError, badRequest, notFound } from "@/server/errors";
import { AttachmentModel, type AttachmentDoc, type AttachmentPurpose } from "@/server/models/attachment.model";
import { ConversationMemberModel } from "@/server/models/conversation-member.model";
import { MessageModel } from "@/server/models/message.model";
import { audit } from "@/server/services/audit.service";
import { conversationService } from "@/server/services/conversation.service";
import { scanBuffer } from "@/server/storage/malware-scan";
import { getStorage, type PresignedUpload } from "@/server/storage/storage";
import type { AttachmentDTO, AttachmentKind } from "@/types/chat";

const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
const SNIFF_BYTES = 4_100;
const THUMB_SIZE = 480;
const AVATAR_SIZE = 256;

/** Formats that must never be accepted regardless of the declared type. */
const DANGEROUS = new Set([
  "application/x-msdownload",
  "application/x-elf",
  "application/x-mach-binary",
  "application/x-sh",
  "application/x-msi",
  "application/vnd.microsoft.portable-executable",
  "application/x-dosexec",
  "application/java-archive",
]);

const OFFICE_ZIP = new Set([
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.oasis.opendocument.text",
  "application/vnd.oasis.opendocument.spreadsheet",
  "application/zip",
]);
const OLE = new Set(["application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint"]);
const TEXTUAL = new Set(["text/plain", "text/csv", "text/markdown", "application/rtf"]);

export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_").replace(/^\.+/, "").trim();
  return (cleaned || "file").slice(0, 120);
}

function storageSafe(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80) || "file";
}

/**
 * Checks that the bytes really are what the client declared. Returns the
 * MIME type to store (the detected one when available).
 */
export function validateSignature(kind: AttachmentKind, declared: string, detected: string | undefined, head: Buffer): string {
  if (detected && DANGEROUS.has(detected)) throw new AppError("UNSUPPORTED_MEDIA_TYPE", "This file type isn't allowed");
  switch (kind) {
    case "image":
      if (!detected || !(IMAGE_TYPES as readonly string[]).includes(detected)) {
        throw new AppError("UNSUPPORTED_MEDIA_TYPE", "The file is not a supported image");
      }
      return detected;
    case "video":
      if (!detected || !(detected.startsWith("video/") || detected === "audio/mp4")) {
        throw new AppError("UNSUPPORTED_MEDIA_TYPE", "The file is not a supported video");
      }
      return detected.startsWith("video/") ? detected : declared;
    case "audio":
    case "voice":
      if (!detected || !(detected.startsWith("audio/") || detected === "video/webm" || detected === "video/mp4")) {
        throw new AppError("UNSUPPORTED_MEDIA_TYPE", "The file is not a supported audio recording");
      }
      return detected.startsWith("audio/") ? detected : declared;
    case "document": {
      if (declared === "application/pdf") {
        if (detected !== "application/pdf") throw new AppError("UNSUPPORTED_MEDIA_TYPE", "The file is not a valid PDF");
        return declared;
      }
      if (OFFICE_ZIP.has(declared)) {
        if (detected !== declared && detected !== "application/zip") {
          throw new AppError("UNSUPPORTED_MEDIA_TYPE", "The file content doesn't match its type");
        }
        return declared;
      }
      if (OLE.has(declared)) {
        if (detected !== "application/x-cfb" && detected !== declared) {
          throw new AppError("UNSUPPORTED_MEDIA_TYPE", "The file content doesn't match its type");
        }
        return declared;
      }
      if (TEXTUAL.has(declared)) {
        if (declared === "application/rtf" && detected === "application/rtf") return declared;
        // Plain text has no signature: require valid UTF-8 without NUL bytes.
        if (detected || head.includes(0) || !isUtf8(head)) {
          throw new AppError("UNSUPPORTED_MEDIA_TYPE", "The file is not valid text");
        }
        return declared;
      }
      throw new AppError("UNSUPPORTED_MEDIA_TYPE", "This file type isn't allowed");
    }
  }
}

function isUtf8(buf: Buffer): boolean {
  try {
    // A truncated multi-byte sequence at the end of the sample is fine.
    new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(0, Math.max(0, buf.length - 4)));
    return true;
  } catch {
    return false;
  }
}

export interface UploadRequest {
  fileName: string;
  mimeType: string;
  size: number;
  purpose: AttachmentPurpose;
  kind?: AttachmentKind;
}

export const uploadService = {
  async requestUpload(userId: string, input: UploadRequest): Promise<{ attachmentId: string; upload: PresignedUpload }> {
    const mime = baseMime(input.mimeType);
    const kind: AttachmentKind | null = input.purpose === "message" ? (input.kind ?? kindForMime(mime)) : "image";
    if (!kind) throw new AppError("UNSUPPORTED_MEDIA_TYPE", "This file type isn't allowed");
    if (!KIND_TYPES[kind].includes(mime)) throw new AppError("UNSUPPORTED_MEDIA_TYPE", "This file type isn't allowed");
    const max = Math.min(input.purpose === "message" ? KIND_MAX_BYTES[kind] : AVATAR_MAX_BYTES, getEnv().MAX_UPLOAD_BYTES);
    if (input.size <= 0) throw badRequest("The file is empty");
    if (input.size > max) throw new AppError("PAYLOAD_TOO_LARGE", `Files of this type can be at most ${Math.floor(max / 1024 / 1024)} MB`);

    const id = new Types.ObjectId();
    const fileName = sanitizeFileName(input.fileName);
    const storageKey = `uploads/${userId}/${id.toString()}/${storageSafe(fileName)}`;
    await AttachmentModel.create({
      _id: id,
      ownerId: oid(userId),
      purpose: input.purpose,
      kind,
      storageKey,
      fileName,
      mimeType: mime,
      size: input.size,
      pendingExpiresAt: new Date(Date.now() + PENDING_TTL_MS),
    });
    const storage = await getStorage();
    const upload = await storage.createUploadUrl(storageKey, mime, input.size);
    return { attachmentId: id.toString(), upload };
  },

  /**
   * Called after the browser finished uploading. Verifies size and real
   * content type, optionally scans for malware, generates thumbnails for
   * images, and marks the attachment ready to be sent.
   */
  async complete(
    userId: string,
    attachmentId: string,
    meta: { durationMs?: number; width?: number; height?: number; waveform?: number[] },
  ): Promise<AttachmentDTO> {
    if (!Types.ObjectId.isValid(attachmentId)) throw notFound("Upload");
    const attachment = await AttachmentModel.findOne({ _id: oid(attachmentId), ownerId: oid(userId) }).lean<AttachmentDoc>();
    if (!attachment) throw notFound("Upload");
    if (attachment.status === "ready") return toAttachmentDTO(attachment);
    if (attachment.status === "rejected") throw new AppError("UNSUPPORTED_MEDIA_TYPE", attachment.rejectedReason ?? "Upload rejected");

    const storage = await getStorage();
    const info = await storage.head(attachment.storageKey);
    if (!info) throw badRequest("The file hasn't been uploaded yet");

    const reject = async (reason: string, code: "UNSUPPORTED_MEDIA_TYPE" | "VALIDATION_ERROR" = "UNSUPPORTED_MEDIA_TYPE") => {
      await AttachmentModel.updateOne({ _id: attachment._id }, { $set: { status: "rejected", rejectedReason: reason } });
      await storage.delete(attachment.storageKey).catch(() => undefined);
      throw new AppError(code, reason);
    };

    if (info.size !== attachment.size) await reject("The uploaded file size doesn't match", "VALIDATION_ERROR");

    const head = await storage.readRange(attachment.storageKey, 0, Math.min(SNIFF_BYTES, info.size) - 1);
    const { fileTypeFromBuffer } = await import("file-type");
    const detected = (await fileTypeFromBuffer(head))?.mime;
    let mimeType: string;
    try {
      mimeType = validateSignature(attachment.kind, attachment.mimeType, detected, head);
    } catch (error) {
      await reject(error instanceof AppError ? error.message : "Unsupported file");
      throw error;
    }

    const needsFullRead = attachment.kind === "image" || !!getEnv().CLAMAV_HOST;
    const full = needsFullRead ? await storage.read(attachment.storageKey) : null;

    if (full) {
      const scan = await scanBuffer(full).catch((err: unknown) => {
        getLogger().error({ err }, "Malware scan failed");
        return { clean: false as const, signature: "scan-unavailable" };
      });
      if (scan && !scan.clean) {
        await audit({ actorId: userId, action: "upload.malware_rejected", targetType: "attachment", targetId: attachmentId, metadata: { signature: scan.signature } });
        await reject("This file was blocked by the malware scanner");
      }
    }

    const update: Record<string, unknown> = { status: "ready", pendingExpiresAt: null, mimeType };
    if (attachment.kind === "image" && full) {
      const sharp = (await import("sharp")).default;
      try {
        const image = sharp(full, { animated: false, limitInputPixels: 80_000_000 });
        const metadata = await image.metadata();
        update.width = metadata.autoOrient?.width ?? metadata.width ?? null;
        update.height = metadata.autoOrient?.height ?? metadata.height ?? null;
        const size = attachment.purpose === "message" ? THUMB_SIZE : AVATAR_SIZE;
        const thumb = await sharp(full, { animated: false })
          .rotate()
          .resize(size, size, { fit: attachment.purpose === "message" ? "inside" : "cover", withoutEnlargement: true })
          .webp({ quality: 78 })
          .toBuffer();
        const thumbnailKey = `${attachment.storageKey}.thumb.webp`;
        await storage.put(thumbnailKey, thumb, "image/webp");
        update.thumbnailKey = thumbnailKey;
      } catch (err) {
        getLogger().warn({ err, attachmentId }, "Image processing failed");
        await reject("The image couldn't be processed");
      }
    } else {
      if (meta.width) update.width = Math.round(meta.width);
      if (meta.height) update.height = Math.round(meta.height);
    }
    if (meta.durationMs !== undefined) update.durationMs = Math.max(0, Math.round(meta.durationMs));
    if (meta.waveform) update.waveform = meta.waveform.slice(0, 64).map((v) => Math.min(1, Math.max(0, Number(v) || 0)));

    const ready = await AttachmentModel.findByIdAndUpdate(attachment._id, { $set: update }, { returnDocument: "after" }).lean<AttachmentDoc>();
    return toAttachmentDTO(ready!);
  },

  /** Deletes an upload that hasn't been sent in any message. */
  async discard(userId: string, attachmentId: string): Promise<void> {
    if (!Types.ObjectId.isValid(attachmentId)) throw notFound("Upload");
    const attachment = await AttachmentModel.findOne({ _id: oid(attachmentId), ownerId: oid(userId) }).lean<AttachmentDoc>();
    if (!attachment) throw notFound("Upload");
    if (attachment.conversationIds.length > 0) throw badRequest("This file was already sent; delete the message instead");
    await this.deleteFiles(attachment);
    await AttachmentModel.deleteOne({ _id: attachment._id });
  },

  /** A message carrying these attachments was deleted; drop files nobody references any more. */
  async releaseAttachments(ids: Types.ObjectId[], conversationId: Types.ObjectId): Promise<void> {
    for (const id of ids) {
      const stillUsedHere = await MessageModel.exists({ conversationId, attachmentIds: id, deletedAt: null });
      if (!stillUsedHere) await AttachmentModel.updateOne({ _id: id }, { $pull: { conversationIds: conversationId } });
      const usedAnywhere = await MessageModel.exists({ attachmentIds: id, deletedAt: null });
      if (!usedAnywhere) {
        const attachment = await AttachmentModel.findByIdAndDelete(id).lean<AttachmentDoc>();
        if (attachment) await this.deleteFiles(attachment);
      }
    }
  },

  async deleteFiles(attachment: AttachmentDoc): Promise<void> {
    const storage = await getStorage();
    await storage.delete(attachment.storageKey).catch(() => undefined);
    if (attachment.thumbnailKey) await storage.delete(attachment.thumbnailKey).catch(() => undefined);
  },

  /**
   * Returns a short-lived signed URL if the user may read the file:
   *  - message files: the user can see at least one message carrying it;
   *  - avatars: any signed-in user.
   */
  async authorizeDownload(userId: string, attachmentId: string, variant: "original" | "thumb" | "download"): Promise<string> {
    if (!Types.ObjectId.isValid(attachmentId)) throw notFound("File");
    const attachment = await AttachmentModel.findById(attachmentId).lean<AttachmentDoc>();
    if (!attachment || attachment.status === "rejected") throw notFound("File");

    const isOwner = attachment.ownerId.toString() === userId;
    if (attachment.purpose === "message" && !isOwner) {
      if (attachment.status !== "ready") throw notFound("File");
      const memberships = await ConversationMemberModel.find({
        userId: oid(userId),
        conversationId: { $in: attachment.conversationIds },
      }).lean();
      let allowed = false;
      for (const m of memberships) {
        const range = conversationService.visibleRange(m);
        if (
          await MessageModel.exists({
            conversationId: m.conversationId,
            attachmentIds: attachment._id,
            deletedAt: null,
            seq: { $gte: range.from, $lte: range.to },
            hiddenFor: { $ne: oid(userId) },
          })
        ) {
          allowed = true;
          break;
        }
      }
      if (!allowed) throw notFound("File");
    }

    const storage = await getStorage();
    if (variant === "thumb" && attachment.thumbnailKey) {
      return storage.createDownloadUrl(attachment.thumbnailKey, { disposition: "inline", contentType: "image/webp" });
    }
    const inlineSafe = ["image", "video", "audio", "voice"].includes(attachment.kind) || attachment.mimeType === "application/pdf";
    return storage.createDownloadUrl(attachment.storageKey, {
      disposition: variant === "download" || !inlineSafe ? "attachment" : "inline",
      fileName: attachment.fileName,
      contentType: attachment.mimeType,
    });
  },
};
