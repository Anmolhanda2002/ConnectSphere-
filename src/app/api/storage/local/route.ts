import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { NextRequest } from "next/server";
import { getEnv } from "@/server/config/env";
import { localPath, verifyLocal, type LocalSignedParams } from "@/server/storage/local-driver";

/**
 * Local-disk stand-in for an S3 bucket (STORAGE_DRIVER=local). Requests are
 * authorised solely by the HMAC signature in the URL, exactly like S3
 * pre-signed URLs, so no session cookie is involved.
 */

function readParams(req: NextRequest): { params: LocalSignedParams; sig: string } | null {
  const q = req.nextUrl.searchParams;
  const op = q.get("op");
  if (op !== "put" && op !== "get") return null;
  return {
    params: {
      op,
      key: q.get("key") ?? "",
      exp: Number(q.get("exp") ?? 0),
      size: Number(q.get("size") ?? 0),
      type: q.get("type") ?? "",
      name: q.get("name") ?? "",
      disp: q.get("disp") ?? "",
    },
    sig: q.get("sig") ?? "",
  };
}

function deny(status: number, message: string): Response {
  return new Response(message, { status, headers: { "content-type": "text/plain" } });
}

export async function PUT(req: NextRequest): Promise<Response> {
  const env = getEnv();
  if (env.STORAGE_DRIVER !== "local") return deny(404, "Not found");
  const parsed = readParams(req);
  if (!parsed || parsed.params.op !== "put" || !verifyLocal(env.SESSION_SECRET, parsed.params, parsed.sig)) {
    return deny(403, "Invalid or expired upload URL");
  }
  if (req.headers.get("content-type") !== parsed.params.type) return deny(400, "Content-Type mismatch");
  if (!req.body) return deny(400, "Missing body");

  const target = localPath(env.LOCAL_STORAGE_DIR, parsed.params.key);
  const temp = `${target}.part-${process.pid}-${Date.now()}`;
  await mkdir(path.dirname(target), { recursive: true });

  let received = 0;
  const limit = parsed.params.size;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      received += chunk.length;
      if (received > limit) done(new Error("too large"));
      else done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(req.body as import("node:stream/web").ReadableStream), counter, createWriteStream(temp));
    if (received !== limit) throw new Error("size mismatch");
    await rename(temp, target);
  } catch {
    await rm(temp, { force: true });
    return deny(400, "Upload size does not match the signed size");
  }
  return new Response(null, { status: 200 });
}

export async function GET(req: NextRequest): Promise<Response> {
  const env = getEnv();
  if (env.STORAGE_DRIVER !== "local") return deny(404, "Not found");
  const parsed = readParams(req);
  if (!parsed || parsed.params.op !== "get" || !verifyLocal(env.SESSION_SECRET, parsed.params, parsed.sig)) {
    return deny(403, "Invalid or expired link");
  }
  const file = localPath(env.LOCAL_STORAGE_DIR, parsed.params.key);
  let size: number;
  try {
    size = (await stat(file)).size;
  } catch {
    return deny(404, "Not found");
  }
  const disposition = parsed.params.name
    ? `${parsed.params.disp === "attachment" ? "attachment" : "inline"}; filename="${parsed.params.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(parsed.params.name)}`
    : parsed.params.disp === "attachment"
      ? "attachment"
      : "inline";
  const headers: Record<string, string> = {
    "content-type": parsed.params.type || "application/octet-stream",
    "content-disposition": disposition,
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox; default-src 'none'; img-src 'self'; media-src 'self'",
    "cache-control": "private, max-age=300",
    "accept-ranges": "bytes",
  };

  // Range support so audio/video can seek.
  const range = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    if (start >= size) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    end = Math.min(end, size - 1);
    start = Math.max(0, start);
    const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) },
    });
  }
  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new Response(stream, { status: 200, headers: { ...headers, "content-length": String(size) } });
}
