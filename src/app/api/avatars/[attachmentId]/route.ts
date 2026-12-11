import { NextResponse } from "next/server";
import { objectId, parseWith, route } from "@/server/http/api";
import { notFound } from "@/server/errors";
import { AttachmentModel } from "@/server/models/attachment.model";
import { oid } from "@/server/dto";
import { uploadService } from "@/server/services/upload.service";

/** Profile and group photos: visible to any signed-in user. */
export const GET = route<{ attachmentId: string }>({}, async ({ req, params, session }) => {
  const id = parseWith(objectId, params.attachmentId);
  const isAvatar = await AttachmentModel.exists({ _id: oid(id), purpose: { $in: ["avatar", "group_avatar"] }, status: "ready" });
  if (!isAvatar) throw notFound("Image");
  const url = await uploadService.authorizeDownload(session!.userId, id, "thumb");
  return NextResponse.redirect(new URL(url, req.url), { status: 302, headers: { "cache-control": "private, max-age=240" } });
});
