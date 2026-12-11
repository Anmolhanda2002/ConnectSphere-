import { z } from "zod";
import { objectId, parseJson, parseWith, route } from "@/server/http/api";
import { uploadService } from "@/server/services/upload.service";

/** Step 2: the server verifies the stored object (size, real content type, malware) and processes images. */
export const POST = route<{ attachmentId: string }>({}, async ({ req, params, session }) => {
  const meta = await parseJson(
    req,
    z.object({
      durationMs: z.number().nonnegative().max(24 * 3600_000).optional(),
      width: z.number().positive().max(20_000).optional(),
      height: z.number().positive().max(20_000).optional(),
      waveform: z.array(z.number().min(0).max(1)).max(64).optional(),
    }),
  );
  return { attachment: await uploadService.complete(session!.userId, parseWith(objectId, params.attachmentId), meta) };
});
