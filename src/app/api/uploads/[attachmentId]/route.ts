import { objectId, parseWith, route } from "@/server/http/api";
import { uploadService } from "@/server/services/upload.service";

/** Deletes an upload that hasn't been sent. */
export const DELETE = route<{ attachmentId: string }>({}, async ({ params, session }) => {
  await uploadService.discard(session!.userId, parseWith(objectId, params.attachmentId));
  return { ok: true };
});
