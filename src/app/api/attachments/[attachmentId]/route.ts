import { NextResponse } from "next/server";
import { z } from "zod";
import { objectId, parseQuery, parseWith, route } from "@/server/http/api";
import { uploadService } from "@/server/services/upload.service";

/** Authorised file access: redirects to a short-lived signed storage URL. */
export const GET = route<{ attachmentId: string }>({}, async ({ req, params, session }) => {
  const { variant } = parseQuery(req, z.object({ variant: z.enum(["original", "thumb", "download"]).default("original") }));
  const url = await uploadService.authorizeDownload(session!.userId, parseWith(objectId, params.attachmentId), variant);
  return NextResponse.redirect(new URL(url, req.url), { status: 302, headers: { "cache-control": "private, max-age=240" } });
});
