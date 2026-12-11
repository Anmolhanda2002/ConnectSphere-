import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { emitWithAck } from "@/lib/socket/socket-ack";
import type { AppClientSocket } from "@/lib/socket/socket-events";
import { GET as getMessages } from "@/app/api/conversations/[conversationId]/messages/route";
import { GET as getConversation } from "@/app/api/conversations/[conversationId]/route";
import {
  call,
  callRoute,
  connectUser,
  nextEvent,
  registerUser,
  startTestServer,
  type TestServer,
  type TestUser,
} from "./helpers/test-server";

let server: TestServer;
let owner: TestUser;
let admin: TestUser;
let member: TestUser;
let outsider: TestUser;
const sockets: AppClientSocket[] = [];

async function as(user: TestUser) {
  const s = await connectUser(server, user);
  sockets.push(s);
  return s;
}

async function createGroup(o: AppClientSocket, memberIds: string[], name = "Weekend trip") {
  return (await call(o, "group_create", { name, memberIds })).conversation;
}

beforeAll(async () => {
  server = await startTestServer();
  [owner, admin, member, outsider] = await Promise.all([
    registerUser("Olivia"),
    registerUser("Adam"),
    registerUser("Mia"),
    registerUser("Oscar"),
  ]);
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});

afterAll(() => server.close());

describe("group lifecycle", () => {
  it("creates a group and announces it to every member", async () => {
    const o = await as(owner);
    const m = await as(member);
    const announced = nextEvent(m, "conversation_created");
    const group = await createGroup(o, [admin.id, member.id]);
    expect(group).toMatchObject({ type: "group", title: "Weekend trip" });
    expect(group.group).toMatchObject({ myRole: "owner", memberCount: 3 });
    expect((await announced).conversation.group?.myRole).toBe("member");

    const detail = await callRoute(getConversation, { token: member.token, params: { conversationId: group.id } });
    expect(detail.json.conversation.members.map((x: { role: string }) => x.role).sort()).toEqual(["member", "member", "owner"]);
  });

  it("exchanges group messages between members", async () => {
    const o = await as(owner);
    const m = await as(member);
    const group = await createGroup(o, [member.id]);
    const received = nextEvent(o, "message_new", (p) => p.message.senderId === member.id);
    await call(m, "message_send", { clientMessageId: randomUUID(), conversationId: group.id, type: "text", text: "Hi all" });
    expect((await received).message.text).toBe("Hi all");
  });

  it("joins via invite link, seeing only messages from that point on", async () => {
    const o = await as(owner);
    const group = await createGroup(o, [member.id]);
    await call(o, "message_send", { clientMessageId: randomUUID(), conversationId: group.id, type: "text", text: "before you joined" });
    const { inviteCode } = await call(o, "group_invite_link", { conversationId: group.id, action: "create" });
    expect(inviteCode).toMatch(/^[A-Za-z0-9_-]{12}$/);

    const x = await as(outsider);
    const joinedEvent = nextEvent(o, "group_member_added");
    const { conversation } = await call(x, "group_join", { inviteCode: inviteCode! });
    expect(conversation.id).toBe(group.id);
    expect((await joinedEvent).users[0]?.id).toBe(outsider.id);

    const history = await callRoute(getMessages, { token: outsider.token, params: { conversationId: group.id } });
    const texts = history.json.messages.map((msg: { text: string }) => msg.text);
    expect(texts).not.toContain("before you joined");
    expect(texts.at(-1)).toMatch(/joined using an invite link/);

    await call(o, "group_invite_link", { conversationId: group.id, action: "revoke" });
    expect(await emitWithAck(x, "group_join", { inviteCode: inviteCode! })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });
});

describe("roles and permissions", () => {
  it("enforces admin-only actions on the server", async () => {
    const o = await as(owner);
    const a = await as(admin);
    const m = await as(member);
    const group = await createGroup(o, [admin.id, member.id]);

    // Members can't change settings, add or remove people by default.
    expect(await emitWithAck(m, "group_update", { conversationId: group.id, settings: { sendPolicy: "admins" } })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    expect(await emitWithAck(m, "group_add_members", { conversationId: group.id, userIds: [outsider.id] })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    expect(await emitWithAck(m, "group_remove_member", { conversationId: group.id, userId: admin.id })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });

    // Promote Adam to admin; admins can then manage members and settings.
    const roleEvent = nextEvent(a, "group_role_updated");
    await call(o, "group_set_role", { conversationId: group.id, userId: admin.id, role: "admin" });
    expect(await roleEvent).toMatchObject({ userId: admin.id, role: "admin" });
    await call(a, "group_update", { conversationId: group.id, name: "Renamed by admin" });
    expect((await call(a, "group_add_members", { conversationId: group.id, userIds: [outsider.id] })).added).toEqual([outsider.id]);

    // An admin can't remove the owner, and only the owner can remove an admin.
    expect(await emitWithAck(a, "group_remove_member", { conversationId: group.id, userId: owner.id })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });

    // Announcement-only mode: members can no longer post.
    await call(a, "group_update", { conversationId: group.id, settings: { sendPolicy: "admins" } });
    expect(
      await emitWithAck(m, "message_send", { clientMessageId: randomUUID(), conversationId: group.id, type: "text", text: "can I?" }),
    ).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    await call(a, "message_send", { clientMessageId: randomUUID(), conversationId: group.id, type: "text", text: "Admins only now" });
  });

  it("removes members, who keep read-only history but can't post", async () => {
    const o = await as(owner);
    const m = await as(member);
    const group = await createGroup(o, [member.id]);
    const removed = nextEvent(m, "group_member_removed");
    await call(o, "group_remove_member", { conversationId: group.id, userId: member.id });
    expect((await removed).userId).toBe(member.id);

    expect(
      await emitWithAck(m, "message_send", { clientMessageId: randomUUID(), conversationId: group.id, type: "text", text: "still here?" }),
    ).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });

    // Messages after removal are invisible to them.
    await call(o, "message_send", { clientMessageId: randomUUID(), conversationId: group.id, type: "text", text: "after removal" });
    const history = await callRoute(getMessages, { token: member.token, params: { conversationId: group.id } });
    expect(history.json.messages.map((x: { text: string }) => x.text)).not.toContain("after removal");
  });

  it("transfers ownership and lets members leave", async () => {
    const o = await as(owner);
    const a = await as(admin);
    const group = await createGroup(o, [admin.id, member.id]);
    expect(await emitWithAck(a, "group_transfer_ownership", { conversationId: group.id, userId: admin.id })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
    await call(o, "group_transfer_ownership", { conversationId: group.id, userId: admin.id });
    const detail = await callRoute(getConversation, { token: owner.token, params: { conversationId: group.id } });
    const roles = Object.fromEntries(detail.json.conversation.members.map((x: { user: { id: string }; role: string }) => [x.user.id, x.role]));
    expect(roles[admin.id]).toBe("owner");
    expect(roles[owner.id]).toBe("admin");

    await call(o, "group_leave", { conversationId: group.id });
    const after = await callRoute(getConversation, { token: admin.token, params: { conversationId: group.id } });
    expect(after.json.conversation.group.memberCount).toBe(2);
  });

  it("hands ownership to someone else when the owner leaves", async () => {
    const o = await as(owner);
    const group = await createGroup(o, [member.id]);
    await call(o, "group_leave", { conversationId: group.id });
    const detail = await callRoute(getConversation, { token: member.token, params: { conversationId: group.id } });
    expect(detail.json.conversation.group.myRole).toBe("owner");
  });

  it("shows group read receipts once every member has read", async () => {
    const o = await as(owner);
    const a = await as(admin);
    const m = await as(member);
    const group = await createGroup(o, [admin.id, member.id]);
    const { message } = await call(o, "message_send", { clientMessageId: randomUUID(), conversationId: group.id, type: "text", text: "read me" });
    await call(a, "message_read", { conversationId: group.id, seq: message.seq });
    const allRead = nextEvent(o, "conversation_read", (p) => p.readUpTo >= message.seq);
    await call(m, "message_read", { conversationId: group.id, seq: message.seq });
    expect((await allRead).userId).toBe(member.id);
  });
});
