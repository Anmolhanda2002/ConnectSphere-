import { z } from "zod";
import { ATTACHMENT_KINDS } from "@/types/chat";
import { parseJson, route } from "@/server/http/api";
import { uploadService } from "@/server/services/upload.service";

/**
 * Step 1 of an upload: validate the declared file and return a short-lived
 * pre-signed URL. The browser then PUTs the bytes straight to storage.
 */
export const POST = route(
  { rateLimit: [{ prefix: "upload", points: 60, windowMs: 10 * 60_000, key: (ctx) => ctx.session?.userId ?? null }] },
  async ({ req, session }) => {
    const input = await parseJson(
      req,
      z.object({
        fileName: z.string().min(1).max(255),
        mimeType: z.string().min(3).max(127),
        size: z.number().int().positive(),
        purpose: z.enum(["message", "avatar", "group_avatar"]),
        kind: z.enum(ATTACHMENT_KINDS).optional(),
      }),
    );
    return uploadService.requestUpload(session!.userId, input);
  },
);
