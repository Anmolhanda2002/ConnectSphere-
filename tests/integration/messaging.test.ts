import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { emitWithAck } from "@/lib/socket/socket-ack";
import type { AppClientSocket } from "@/lib/socket/socket-events";
import { GET as getMessages } from "@/app/api/conversations/[conversationId]/messages/route";
import { GET as listConversations } from "@/app/api/conversations/route";
import { GET as search } from "@/app/api/search/route";
import { POST as block } from "@/app/api/blocks/route";
import { MessageModel } from "@/server/models/message.model";
import {
  call,
  callRoute,
  connectUser,
  expectNoEvent,
  nextEvent,
  registerUser,
  startTestServer,
  type TestServer,
  type TestUser,
} from "./helpers/test-server";

let server: TestServer;
let alice: TestUser;
let bob: TestUser;
let carol: TestUser;
const sockets: AppClientSocket[] = [];

async function connectAs(user: TestUser) {
  const socket = await connectUser(server, user);
  sockets.push(socket);
  return socket;
}

async function openChat(a: AppClientSocket, otherId: string) {
  return (await call(a, "conversation_create", { userId: otherId })).conversation;
}

function sendText(socket: AppClientSocket, conversationId: string, text: string, clientMessageId = randomUUID()) {
  return call(socket, "message_send", { clientMessageId, conversationId, type: "text", text });
}

beforeAll(async () => {
  server = await startTestServer();
  [alice, bob, carol] = await Promise.all([registerUser("Alice"), registerUser("Bob"), registerUser("Carol")]);
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});

afterAll(async () => {
  await server.close();
});

describe("private messaging", () => {
  it("delivers a message instantly, persisted before the sender's acknowledgement", async () => {
    const a = await connectAs(alice);
    const b = await connectAs(bob);
    const conversation = await openChat(a, bob.id);
    expect(conversation.peer?.id).toBe(bob.id);

    const incoming = nextEvent(b, "message_new");
    const { message, duplicate } = await sendText(a, conversation.id, "Hello Bob!");
    expect(duplicate).toBe(false);
    expect(message).toMatchObject({ senderId: alice.id, text: "Hello Bob!", seq: 1, type: "text" });

    // Acknowledged only after it is in MongoDB.
    expect(await MessageModel.exists({ _id: message.id })).toBeTruthy();
    const received = await incoming;
    expect(received.message.id).toBe(message.id);
  });

  it("never duplicates a message when the client retries with the same id", async () => {
    const a = await connectAs(alice);
    const conversation = await openChat(a, bob.id);
    const clientMessageId = randomUUID();
    const [first, second, third] = await Promise.all([
      sendText(a, conversation.id, "once", clientMessageId),
      sendText(a, conversation.id, "once", clientMessageId),
      sendText(a, conversation.id, "once", clientMessageId),
    ]);
    expect(new Set([first.message.id, second.message.id, third.message.id]).size).toBe(1);
    expect([first, second, third].filter((r) => !r.duplicate)).toHaveLength(1);
    expect(await MessageModel.countDocuments({ clientMessageId })).toBe(1);
  });

  it("orders concurrent sends with strictly increasing sequence numbers", async () => {
    const a = await connectAs(alice);
    const b = await connectAs(bob);
    const conversation = await openChat(a, bob.id);
    const results = await Promise.all([
      ...Array.from({ length: 10 }, (_, i) => sendText(a, conversation.id, `a${i}`)),
      ...Array.from({ length: 10 }, (_, i) => sendText(b, conversation.id, `b${i}`)),
    ]);
    const seqs = results.map((r) => r.message.seq).sort((x, y) => x - y);
    expect(new Set(seqs).size).toBe(20);
    for (let i = 1; i < seqs.length; i++) expect(seqs[i]).toBe(seqs[i - 1]! + 1);
  });

  it("reports delivery and read receipts back to the sender", async () => {
    const a = await connectAs(alice);
    const b = await connectAs(bob);
    const conversation = await openChat(a, bob.id);
    const { message } = await sendText(a, conversation.id, "Did you get this?");

    const delivered = nextEvent(a, "message_delivered", (p) => p.userId === bob.id && p.lastDeliveredSeq >= message.seq);
    await call(b, "message_delivered", { items: [{ conversationId: conversation.id, seq: message.seq }] });
    const d = await delivered;
    expect(d.deliveredUpTo).toBeGreaterThanOrEqual(message.seq);
    expect(d.readUpTo).toBeLessThan(message.seq);

    const read = nextEvent(a, "conversation_read", (p) => p.userId === bob.id);
    await call(b, "message_read", { conversationId: conversation.id, seq: message.seq });
    expect((await read).readUpTo).toBeGreaterThanOrEqual(message.seq);
  });

  it("caps receipts at the last real message", async () => {
    const a = await connectAs(alice);
    const b = await connectAs(bob);
    const conversation = await openChat(a, bob.id);
    await call(b, "message_read", { conversationId: conversation.id, seq: 1_000_000 });
    const res = await callRoute(listConversations, { token: bob.token });
    const mine = res.json.items.find((c: { id: string }) => c.id === conversation.id);
    expect(mine.myLastReadSeq).toBeLessThanOrEqual(mine.lastSeq);
  });

  it("lets an offline recipient catch up from the database after reconnecting", async () => {
    const a = await connectAs(alice);
    const conversation = await openChat(a, bob.id);
    const before = await callRoute(getMessages, { token: bob.token, params: { conversationId: conversation.id } });
    const lastSeen = before.json.messages.at(-1)?.seq ?? 0;

    // Bob is offline while these arrive.
    await sendText(a, conversation.id, "missed 1");
    await sendText(a, conversation.id, "missed 2");

    const b = await connectAs(bob);
    const list = await callRoute(listConversations, { token: bob.token });
    const summary = list.json.items.find((c: { id: string }) => c.id === conversation.id);
    expect(summary.unreadCount).toBeGreaterThanOrEqual(2);

    const missed = await callRoute(getMessages, {
      token: bob.token,
      params: { conversationId: conversation.id },
      path: `/api/conversations/${conversation.id}/messages?after=${lastSeen}`,
    });
    expect(missed.json.messages.map((m: { text: string }) => m.text)).toEqual(["missed 1", "missed 2"]);
    expect(b.connected).toBe(true);
  });

  it("paginates history with a sequence cursor", async () => {
    const a = await connectAs(alice);
    const conversation = await openChat(a, carol.id);
    for (let i = 1; i <= 7; i++) await sendText(a, conversation.id, `m${i}`);
    const page1 = await callRoute(getMessages, {
      token: carol.token,
      params: { conversationId: conversation.id },
      path: `/api/conversations/${conversation.id}/messages?limit=3`,
    });
    expect(page1.json.messages.map((m: { text: string }) => m.text)).toEqual(["m5", "m6", "m7"]);
    expect(page1.json.hasMoreBefore).toBe(true);
    const page2 = await callRoute(getMessages, {
      token: carol.token,
      params: { conversationId: conversation.id },
      path: `/api/conversations/${conversation.id}/messages?limit=3&before=${page1.json.messages[0].seq}`,
    });
    expect(page2.json.messages.map((m: { text: string }) => m.text)).toEqual(["m2", "m3", "m4"]);
  });
});

describe("authorization", () => {
  it("hides conversations from non-members", async () => {
    const a = await connectAs(alice);
    const c = await connectAs(carol);
    const conversation = await openChat(a, bob.id);

    const res = await emitWithAck(c, "message_send", {
      clientMessageId: randomUUID(),
      conversationId: conversation.id,
      type: "text",
      text: "intrusion",
    });
    expect(res).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });

    const history = await callRoute(getMessages, { token: carol.token, params: { conversationId: conversation.id } });
    expect(history.status).toBe(404);
  });

  it("does not deliver a conversation's messages to outsiders", async () => {
    const a = await connectAs(alice);
    const c = await connectAs(carol);
    const conversation = await openChat(a, bob.id);
    const noLeak = expectNoEvent(c, "message_new");
    await sendText(a, conversation.id, "private");
    await noLeak;
  });

  it("only returns search results from the caller's own conversations", async () => {
    const a = await connectAs(alice);
    const conversation = await openChat(a, bob.id);
    await sendText(a, conversation.id, "the secret password is swordfish");

    const asBob = await callRoute(search, { token: bob.token, path: "/api/search?q=swordfish&scope=messages" });
    expect(asBob.json.messages.length).toBeGreaterThan(0);
    const asCarol = await callRoute(search, { token: carol.token, path: "/api/search?q=swordfish&scope=messages" });
    expect(asCarol.json.messages).toHaveLength(0);
    const partial = await callRoute(search, { token: bob.token, path: "/api/search?q=swordf&scope=messages" });
    expect(partial.json.messages.length).toBeGreaterThan(0);
  });

  it("stops messages in both directions once someone is blocked", async () => {
    const dave = await registerUser("Dave");
    const erin = await registerUser("Erin");
    const d = await connectAs(dave);
    const e = await connectAs(erin);
    const conversation = await openChat(d, erin.id);
    await sendText(d, conversation.id, "hi");

    const res = await callRoute(block, { method: "POST", token: erin.token, body: { userId: dave.id } });
    expect(res.status).toBe(200);

    const fromBlocked = await emitWithAck(d, "message_send", { clientMessageId: randomUUID(), conversationId: conversation.id, type: "text", text: "hello?" });
    expect(fromBlocked).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    const fromBlocker = await emitWithAck(e, "message_send", { clientMessageId: randomUUID(), conversationId: conversation.id, type: "text", text: "bye" });
    expect(fromBlocker).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });
});

describe("message management", () => {
  it("edits, replies, reacts, pins, stars, forwards and deletes", async () => {
    const a = await connectAs(alice);
    const b = await connectAs(bob);
    const chat = await openChat(a, bob.id);
    const other = await openChat(a, carol.id);
    const { message: original } = await sendText(a, chat.id, "Lunch at noon?");

    // Edit (author only)
    const edited = nextEvent(b, "message_edited");
    const { message: updated } = await call(a, "message_edit", { messageId: original.id, text: "Lunch at 1pm?" });
    expect(updated.editedAt).not.toBeNull();
    expect((await edited).message.text).toBe("Lunch at 1pm?");
    expect(await emitWithAck(b, "message_edit", { messageId: original.id, text: "hijack" })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });

    // Reply
    const { message: reply } = await call(b, "message_send", {
      clientMessageId: randomUUID(),
      conversationId: chat.id,
      type: "text",
      text: "Sure!",
      replyToId: original.id,
    });
    expect(reply.replyTo).toMatchObject({ messageId: original.id, preview: "Lunch at 1pm?" });

    // Reactions: one per user, counts update, author notified
    const reactionEvent = nextEvent(a, "message_reaction_updated");
    const notification = nextEvent(a, "notification_new");
    await call(b, "message_reaction", { messageId: original.id, emoji: "👍" });
    expect((await reactionEvent).reactions).toEqual([{ emoji: "👍", count: 1 }]);
    expect((await notification).notification.type).toBe("message_reaction");
    const changed = await call(b, "message_reaction", { messageId: original.id, emoji: "❤️" });
    expect(changed.reactions).toEqual([{ emoji: "❤️", count: 1 }]);
    expect(await emitWithAck(b, "message_reaction", { messageId: original.id, emoji: "not-an-emoji" })).toMatchObject({ ok: false });

    // Pin and star
    const pinned = nextEvent(b, "message_pinned");
    await call(a, "message_pin", { messageId: original.id, pinned: true });
    expect((await pinned).pinned).toBe(true);
    await call(b, "message_star", { messageId: original.id, starred: true });

    // Forward to a conversation the sender belongs to
    const { messages: forwarded } = await call(a, "message_forward", { messageId: original.id, conversationIds: [other.id] });
    expect(forwarded[0]).toMatchObject({ conversationId: other.id, forwarded: true, text: "Lunch at 1pm?" });

    // Delete for everyone: content wiped, replies updated, recipients told
    const deleted = nextEvent(b, "message_deleted");
    await call(a, "message_delete", { messageId: original.id, scope: "everyone" });
    expect(await deleted).toMatchObject({ messageId: original.id, scope: "everyone" });
    const stored = await MessageModel.findById(original.id).lean();
    expect(stored).toMatchObject({ text: "", pinnedAt: null });
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    const replyStored = await MessageModel.findById(reply.id).lean();
    expect(replyStored?.replyTo?.deleted).toBe(true);

    // Delete for me only hides it for that user
    await call(b, "message_delete", { messageId: reply.id, scope: "me" });
    const bobView = await callRoute(getMessages, { token: bob.token, params: { conversationId: chat.id } });
    expect(bobView.json.messages.some((m: { id: string }) => m.id === reply.id)).toBe(false);
    const aliceView = await callRoute(getMessages, { token: alice.token, params: { conversationId: chat.id } });
    expect(aliceView.json.messages.some((m: { id: string }) => m.id === reply.id)).toBe(true);
  });

  it("refuses to forward into a conversation the user isn't part of", async () => {
    const a = await connectAs(alice);
    const b = await connectAs(bob);
    const chat = await openChat(a, bob.id);
    const bobCarol = await openChat(b, carol.id);
    const { message } = await sendText(a, chat.id, "for bob only");
    const res = await emitWithAck(a, "message_forward", { messageId: message.id, conversationIds: [bobCarol.id] });
    expect(res).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });
});

describe("typing indicators", () => {
  it("relays typing to the other participants only", async () => {
    const a = await connectAs(alice);
    const b = await connectAs(bob);
    const c = await connectAs(carol);
    const chat = await openChat(a, bob.id);
    const typing = nextEvent(b, "user_typing");
    const quietForCarol = expectNoEvent(c, "user_typing");
    const quietForAlice = expectNoEvent(a, "user_typing");
    await call(a, "typing_start", { conversationId: chat.id });
    expect(await typing).toMatchObject({ conversationId: chat.id, userId: alice.id, isTyping: true });
    await quietForCarol;
    await quietForAlice;

    const outsider = await emitWithAck(c, "typing_start", { conversationId: chat.id });
    expect(outsider).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });
});
