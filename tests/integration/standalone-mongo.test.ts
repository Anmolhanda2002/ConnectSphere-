import { randomUUID } from "node:crypto";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppClientSocket } from "@/lib/socket/socket-events";
import { connectMongo, disconnectMongo, supportsTransactions } from "@/lib/database/mongoose";
import { MessageModel } from "@/server/models/message.model";
import { call, connectUser, registerUser, startTestServer, type TestServer, type TestUser } from "./helpers/test-server";

/**
 * Many local installs run MongoDB as a standalone server (no replica set),
 * where transactions are rejected. The app must still let people start chats,
 * create groups and send messages there.
 */
let standalone: MongoMemoryServer;
let server: TestServer;
let alice: TestUser;
let bob: TestUser;
const sockets: AppClientSocket[] = [];

beforeAll(async () => {
  // Swap the shared replica-set connection for a standalone server.
  await disconnectMongo();
  standalone = await MongoMemoryServer.create();
  await connectMongo(standalone.getUri("cs-standalone"));
  for (const model of Object.values(mongoose.models)) await model.syncIndexes();

  server = await startTestServer();
  [alice, bob] = await Promise.all([registerUser("Alice"), registerUser("Bob")]);
});

afterAll(async () => {
  for (const s of sockets.splice(0)) s.disconnect();
  await server.close();
  await disconnectMongo();
  await standalone.stop();
});

async function connectAs(user: TestUser) {
  const socket = await connectUser(server, user);
  sockets.push(socket);
  return socket;
}

describe("standalone MongoDB (no transactions)", () => {
  it("detects that transactions are unavailable", async () => {
    await expect(supportsTransactions()).resolves.toBe(false);
  });

  it("starts a private chat and sends a message", async () => {
    const a = await connectAs(alice);
    const { conversation } = await call(a, "conversation_create", { userId: bob.id });
    expect(conversation.peer?.id).toBe(bob.id);

    // Opening the same chat again returns the existing conversation.
    const again = await call(a, "conversation_create", { userId: bob.id });
    expect(again.conversation.id).toBe(conversation.id);

    const sent = await call(a, "message_send", {
      clientMessageId: randomUUID(),
      conversationId: conversation.id,
      type: "text",
      text: "Hello from a standalone server",
    });
    expect(sent.message.seq).toBe(1);
    expect(await MessageModel.countDocuments({ conversationId: conversation.id })).toBe(1);
  });

  it("creates a group with its system messages", async () => {
    const a = await connectAs(alice);
    const { conversation } = await call(a, "group_create", { name: "Hikers", memberIds: [bob.id] });
    expect(conversation.type).toBe("group");
    expect(await MessageModel.countDocuments({ conversationId: conversation.id, type: "system" })).toBe(2);
  });
});
