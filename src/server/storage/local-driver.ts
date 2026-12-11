import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Env } from "@/server/config/env";
import { DOWNLOAD_URL_TTL_SECONDS, UPLOAD_URL_TTL_SECONDS, type StorageDriver } from "./storage";

/**
 * Development / single-node storage on the local disk, exposed through
 * /api/storage/local with HMAC-signed, expiring URLs — the same flow as S3
 * pre-signed URLs. Not suitable for multiple instances unless the directory
 * is shared.
 */

const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,400}$/;

export function assertSafeKey(key: string): void {
  if (!KEY_RE.test(key) || key.includes("..") || key.includes("//")) throw new Error("Invalid storage key");
}

export interface LocalSignedParams {
  op: "put" | "get";
  key: string;
  exp: number;
  /** put: exact byte size; get: unused (0). */
  size: number;
  type: string;
  name: string;
  disp: string;
}

function canonical(p: LocalSignedParams): string {
  return [p.op, p.key, p.exp, p.size, p.type, p.name, p.disp].join("\n");
}

export function signLocal(secret: string, params: LocalSignedParams): string {
  return createHmac("sha256", `local-storage:${secret}`).update(canonical(params)).digest("base64url");
}

export function verifyLocal(secret: string, params: LocalSignedParams, signature: string): boolean {
  const expected = Buffer.from(signLocal(secret, params));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) && params.exp * 1000 > Date.now();
}

export function localPath(baseDir: string, key: string): string {
  assertSafeKey(key);
  const root = path.resolve(baseDir);
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error("Invalid storage key");
  return full;
}

function toQuery(params: LocalSignedParams, sig: string): string {
  const q = new URLSearchParams({
    op: params.op,
    key: params.key,
    exp: String(params.exp),
    size: String(params.size),
    type: params.type,
    name: params.name,
    disp: params.disp,
    sig,
  });
  return `/api/storage/local?${q.toString()}`;
}

export function createLocalDriver(env: Env): StorageDriver {
  const baseDir = env.LOCAL_STORAGE_DIR;
  const secret = env.SESSION_SECRET;

  return {
    name: "local",
    async createUploadUrl(key, contentType, size, expiresInSeconds = UPLOAD_URL_TTL_SECONDS) {
      assertSafeKey(key);
      const params: LocalSignedParams = {
        op: "put",
        key,
        exp: Math.floor(Date.now() / 1000) + expiresInSeconds,
        size,
        type: contentType,
        name: "",
        disp: "",
      };
      return { url: toQuery(params, signLocal(secret, params)), method: "PUT", headers: { "content-type": contentType } };
    },
    async createDownloadUrl(key, options) {
      assertSafeKey(key);
      const params: LocalSignedParams = {
        op: "get",
        key,
        exp: Math.floor(Date.now() / 1000) + (options.expiresInSeconds ?? DOWNLOAD_URL_TTL_SECONDS),
        size: 0,
        type: options.contentType ?? "application/octet-stream",
        name: options.fileName ?? "",
        disp: options.disposition,
      };
      return toQuery(params, signLocal(secret, params));
    },
    async head(key) {
      try {
        const s = await stat(localPath(baseDir, key));
        return { size: s.size, contentType: null };
      } catch {
        return null;
      }
    },
    async readRange(key, start, end) {
      const handle = await open(localPath(baseDir, key), "r");
      try {
        const length = end - start + 1;
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, start);
        return buffer.subarray(0, bytesRead);
      } finally {
        await handle.close();
      }
    },
    read: (key) => readFile(localPath(baseDir, key)),
    async put(key, data) {
      const file = localPath(baseDir, key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, data);
    },
    async delete(key) {
      await rm(localPath(baseDir, key), { force: true });
    },
  };
}
