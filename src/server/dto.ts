import { Types } from "mongoose";
import type { AttachmentDoc } from "@/server/models/attachment.model";
import { UserModel, type UserDoc } from "@/server/models/user.model";
import type { AttachmentDTO, UserSummary } from "@/types/chat";

export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
export const oid = (id: string) => new Types.ObjectId(id);
export const idStr = (id: Types.ObjectId | string | null | undefined): string | null => (id ? id.toString() : null);

/** Avatars are served through an authorised redirect so storage stays private. */
export const avatarUrl = (attachmentId: Types.ObjectId | null | undefined): string | null =>
  attachmentId ? `/api/avatars/${attachmentId.toString()}` : null;

export function toAttachmentDTO(a: AttachmentDoc): AttachmentDTO {
  const id = a._id.toString();
  return {
    id,
    kind: a.kind,
    fileName: a.fileName,
    mimeType: a.mimeType,
    size: a.size,
    width: a.width ?? null,
    height: a.height ?? null,
    durationMs: a.durationMs ?? null,
    waveform: a.waveform ?? [],
    url: `/api/attachments/${id}`,
    thumbnailUrl: a.thumbnailKey ? `/api/attachments/${id}?variant=thumb` : null,
  };
}

type SummarySource = Pick<UserDoc, "_id" | "name" | "username" | "avatarAttachmentId" | "deletedAt">;

export function toUserSummary(u: SummarySource): UserSummary {
  if (u.deletedAt) {
    return { id: u._id.toString(), name: "Deleted account", username: "deleted", avatarUrl: null, deleted: true };
  }
  return { id: u._id.toString(), name: u.name, username: u.username, avatarUrl: avatarUrl(u.avatarAttachmentId) };
}

export const SUMMARY_FIELDS = { name: 1, username: 1, avatarAttachmentId: 1, deletedAt: 1 } as const;

/** Loads user summaries for many ids in one query. Unknown ids map to a "deleted" placeholder. */
export async function loadUserSummaries(ids: Iterable<string>): Promise<Map<string, UserSummary>> {
  const unique = Array.from(new Set(ids)).filter((id) => Types.ObjectId.isValid(id));
  const users = unique.length
    ? await UserModel.find({ _id: { $in: unique.map(oid) } }, SUMMARY_FIELDS).lean<SummarySource[]>()
    : [];
  const map = new Map(users.map((u) => [u._id.toString(), toUserSummary(u)]));
  for (const id of unique) {
    if (!map.has(id)) map.set(id, { id, name: "Deleted account", username: "deleted", avatarUrl: null, deleted: true });
  }
  return map;
}
