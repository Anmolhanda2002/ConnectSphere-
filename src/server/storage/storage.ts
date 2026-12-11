import { getEnv } from "@/server/config/env";
import { globalSingleton } from "@/lib/global-singleton";

export interface PresignedUpload {
  url: string;
  method: "PUT";
  /** Headers the client must send with the upload (they are part of the signature). */
  headers: Record<string, string>;
}

export interface ObjectInfo {
  size: number;
  contentType: string | null;
}

export interface DownloadOptions {
  fileName?: string;
  contentType?: string;
  /** "inline" lets browsers render images/video; "attachment" forces a download. */
  disposition: "inline" | "attachment";
  expiresInSeconds?: number;
}

/**
 * Object storage abstraction. Files go straight from the browser to storage
 * via short-lived pre-signed URLs; the application server only signs, checks
 * metadata and generates thumbnails. Buckets stay private: every download
 * goes through an authorised redirect to a signed URL.
 */
export interface StorageDriver {
  readonly name: "s3" | "local";
  createUploadUrl(key: string, contentType: string, size: number, expiresInSeconds?: number): Promise<PresignedUpload>;
  createDownloadUrl(key: string, options: DownloadOptions): Promise<string>;
  head(key: string): Promise<ObjectInfo | null>;
  /** Reads bytes [start, end] inclusive. */
  readRange(key: string, start: number, end: number): Promise<Buffer>;
  read(key: string): Promise<Buffer>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export const UPLOAD_URL_TTL_SECONDS = 15 * 60;
export const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;

export function contentDisposition(disposition: "inline" | "attachment", fileName?: string): string {
  if (!fileName) return disposition;
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

const state = globalSingleton<{ driver: StorageDriver | null }>("storage", () => ({ driver: null }));

export async function getStorage(): Promise<StorageDriver> {
  if (state.driver) return state.driver;
  const env = getEnv();
  if (env.STORAGE_DRIVER === "s3") {
    const { createS3Driver } = await import("./s3-driver");
    state.driver = createS3Driver(env);
  } else {
    const { createLocalDriver } = await import("./local-driver");
    state.driver = createLocalDriver(env);
  }
  return state.driver;
}

/** Test hook. */
export function setStorage(driver: StorageDriver | null): void {
  state.driver = driver;
}
