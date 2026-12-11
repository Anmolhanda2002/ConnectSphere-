import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AppClientSocket } from "@/lib/socket/socket-events";
import { GET as downloadAttachment } from "@/app/api/attachments/[attachmentId]/route";
import { POST as completeUpload } from "@/app/api/uploads/[attachmentId]/complete/route";
import { POST as requestUpload } from "@/app/api/uploads/route";
import { GET as localGet, PUT as localPut } from "@/app/api/storage/local/route";
import { validateSignature } from "@/server/services/upload.service";
import {
  call,
  callRoute,
  connectUser,
  nextEvent,
  registerUser,
  startTestServer,
  TEST_ORIGIN,
  type TestServer,
  type TestUser,
} from "./helpers/test-server";

let server: TestServer;
let alice: TestUser;
let bob: TestUser;
let mallory: TestUser;
const sockets: AppClientSocket[] = [];

async function upload(user: TestUser, file: { name: string; type: string; data: Buffer; kind?: string }) {
  const requested = await callRoute(requestUpload, {
    method: "POST",
    token: user.token,
    body: { fileName: file.name, mimeType: file.type, size: file.data.length, purpose: "message", kind: file.kind },
  });
  if (requested.status !== 200) return { requested, completed: null };
  const { attachmentId, upload: target } = requested.json;
  const put = await localPut(
    new NextRequest(new URL(target.url, TEST_ORIGIN), {
      method: "PUT",
      headers: target.headers,
      body: new Uint8Array(file.data),
      duplex: "half",
    } as ConstructorParameters<typeof NextRequest>[1]),
  );
  expect(put.status).toBe(200);
  const completed = await callRoute(completeUpload, { method: "POST", token: user.token, body: {}, params: { attachmentId } });
  return { requested, completed, attachmentId: attachmentId as string };
}

beforeAll(async () => {
  server = await startTestServer();
  [alice, bob, mallory] = await Promise.all([registerUser("Alice"), registerUser("Bob"), registerUser("Mallory")]);
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});

afterAll(() => server.close());

describe("media uploads", () => {
  it("uploads an image directly to storage, verifies it, makes a thumbnail and sends it", async () => {
    const png = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#2563eb" } }).png().toBuffer();
    const { completed, attachmentId } = await upload(alice, { name: "beach.png", type: "image/png", data: png });
    expect(completed?.status).toBe(200);
    expect(completed?.json.attachment).toMatchObject({ kind: "image", width: 1200, height: 800, mimeType: "image/png" });
    expect(completed?.json.attachment.thumbnailUrl).toContain("variant=thumb");

    const a = await connectUser(server, alice);
    const b = await connectUser(server, bob);
    sockets.push(a, b);
    const { conversation } = await call(a, "conversation_create", { userId: bob.id });
    const incoming = nextEvent(b, "message_new");
    await call(a, "message_send", {
      clientMessageId: randomUUID(),
      conversationId: conversation.id,
      type: "image",
      text: "Look!",
      attachmentIds: [attachmentId!],
    });
    expect((await incoming).message.attachments[0]?.id).toBe(attachmentId);

    // The recipient may download it; an outsider may not.
    const asBob = await callRoute(downloadAttachment, { token: bob.token, params: { attachmentId: attachmentId! } });
    expect(asBob.status).toBe(302);
    const signed = asBob.headers.get("location")!;
    const fetched = await localGet(new NextRequest(new URL(signed, TEST_ORIGIN)));
    expect(fetched.status).toBe(200);
    expect(fetched.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await fetched.arrayBuffer()).equals(png)).toBe(true);

    const asMallory = await callRoute(downloadAttachment, { token: mallory.token, params: { attachmentId: attachmentId! } });
    expect(asMallory.status).toBe(404);
  });

  it("rejects a file whose content doesn't match its declared type", async () => {
    const fake = Buffer.from("MZ this is really an executable pretending to be a PNG".padEnd(200, "x"));
    const { completed } = await upload(alice, { name: "cute-cat.png", type: "image/png", data: fake });
    expect(completed?.status).toBe(415);
  });

  it("rejects disallowed types and oversized files before issuing an upload URL", async () => {
    const exe = await callRoute(requestUpload, {
      method: "POST",
      token: alice.token,
      body: { fileName: "setup.exe", mimeType: "application/x-msdownload", size: 1000, purpose: "message", kind: "document" },
    });
    expect(exe.status).toBe(415);
    const huge = await callRoute(requestUpload, {
      method: "POST",
      token: alice.token,
      body: { fileName: "huge.png", mimeType: "image/png", size: 500 * 1024 * 1024, purpose: "message", kind: "image" },
    });
    expect(huge.status).toBe(413);
  });

  it("refuses a tampered or expired signed URL", async () => {
    const requested = await callRoute(requestUpload, {
      method: "POST",
      token: alice.token,
      body: { fileName: "a.txt", mimeType: "text/plain", size: 5, purpose: "message", kind: "document" },
    });
    const url = new URL(requested.json.upload.url, TEST_ORIGIN);
    url.searchParams.set("size", "999999");
    const res = await localPut(
      new NextRequest(url, {
        method: "PUT",
        headers: { "content-type": "text/plain" },
        body: new Uint8Array(Buffer.from("hello")),
        duplex: "half",
      } as ConstructorParameters<typeof NextRequest>[1]),
    );
    expect(res.status).toBe(403);
  });

  it("does not let users send someone else's upload", async () => {
    const txt = Buffer.from("meeting notes\n");
    const { attachmentId } = await upload(bob, { name: "notes.txt", type: "text/plain", data: txt, kind: "document" });
    const a = await connectUser(server, alice);
    sockets.push(a);
    const { conversation } = await call(a, "conversation_create", { userId: bob.id });
    const { emitWithAck } = await import("@/lib/socket/socket-ack");
    const res = await emitWithAck(a, "message_send", {
      clientMessageId: randomUUID(),
      conversationId: conversation.id,
      type: "document",
      attachmentIds: [attachmentId!],
    });
    expect(res).toMatchObject({ ok: false, error: { code: "VALIDATION_ERROR" } });
  });
});

describe("signature validation", () => {
  it("accepts real formats and rejects mismatches", () => {
    const empty = Buffer.alloc(0);
    expect(validateSignature("image", "image/png", "image/png", empty)).toBe("image/png");
    expect(() => validateSignature("image", "image/png", undefined, empty)).toThrow();
    expect(validateSignature("document", "application/pdf", "application/pdf", empty)).toBe("application/pdf");
    expect(() => validateSignature("document", "application/pdf", "application/zip", empty)).toThrow();
    expect(validateSignature("document", "text/plain", undefined, Buffer.from("hello world"))).toBe("text/plain");
    expect(() => validateSignature("document", "text/plain", undefined, Buffer.from([0x68, 0x00, 0x69]))).toThrow();
    expect(() => validateSignature("document", "text/plain", "application/x-msdownload", empty)).toThrow();
    expect(validateSignature("voice", "audio/webm", "video/webm", empty)).toBe("audio/webm");
  });
});
