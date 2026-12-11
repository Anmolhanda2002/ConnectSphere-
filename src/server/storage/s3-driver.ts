import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Env } from "@/server/config/env";
import { contentDisposition, DOWNLOAD_URL_TTL_SECONDS, UPLOAD_URL_TTL_SECONDS, type StorageDriver } from "./storage";

/** Cloudflare R2 or any S3-compatible service. */
export function createS3Driver(env: Env): StorageDriver {
  const endpoint = env.S3_ENDPOINT ?? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const client = new S3Client({
    region: env.S3_REGION,
    endpoint,
    forcePathStyle: !!env.S3_ENDPOINT,
    credentials: { accessKeyId: env.R2_ACCESS_KEY_ID!, secretAccessKey: env.R2_SECRET_ACCESS_KEY! },
  });
  const Bucket = env.R2_BUCKET_NAME!;

  async function body(key: string, range?: string): Promise<Buffer> {
    const res = await client.send(new GetObjectCommand({ Bucket, Key: key, Range: range }));
    const bytes = await res.Body!.transformToByteArray();
    return Buffer.from(bytes);
  }

  return {
    name: "s3",
    async createUploadUrl(key, contentType, size, expiresInSeconds = UPLOAD_URL_TTL_SECONDS) {
      // Content-Type and Content-Length are signed: the client can't upload a different size or type.
      const url = await getSignedUrl(
        client,
        new PutObjectCommand({ Bucket, Key: key, ContentType: contentType, ContentLength: size }),
        { expiresIn: expiresInSeconds, signableHeaders: new Set(["content-type", "content-length"]) },
      );
      return { url, method: "PUT", headers: { "content-type": contentType } };
    },
    async createDownloadUrl(key, options) {
      return getSignedUrl(
        client,
        new GetObjectCommand({
          Bucket,
          Key: key,
          ResponseContentDisposition: contentDisposition(options.disposition, options.fileName),
          ResponseContentType: options.contentType,
        }),
        { expiresIn: options.expiresInSeconds ?? DOWNLOAD_URL_TTL_SECONDS },
      );
    },
    async head(key) {
      try {
        const res = await client.send(new HeadObjectCommand({ Bucket, Key: key }));
        return { size: res.ContentLength ?? 0, contentType: res.ContentType ?? null };
      } catch (error) {
        if ((error as { name?: string }).name === "NotFound") return null;
        throw error;
      }
    },
    readRange: (key, start, end) => body(key, `bytes=${start}-${end}`),
    read: (key) => body(key),
    async put(key, data, contentType) {
      await client.send(new PutObjectCommand({ Bucket, Key: key, Body: data, ContentType: contentType }));
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
  };
}
