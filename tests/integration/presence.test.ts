import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { AppClientSocket } from "@/lib/socket/socket-events";
import { PATCH as updateSettings } from "@/app/api/me/settings/route";
import { POST as addContact } from "@/app/api/contacts/route";
import { presenceService } from "@/server/realtime/presence";
import { UserModel } from "@/server/models/user.model";
import {
  call,
  callRoute,
  connectUser,
  expectNoEvent,
  nextEvent,
  registerUser,
  sleep,
  startTestServer,
  type TestServer,
  type TestUser,
} from "./helpers/test-server";

let server: TestServer;
const sockets: AppClientSocket[] = [];

async function as(user: TestUser) {
  const s = await connectUser(server, user);
  sockets.push(s);
  return s;
}

async function onlineSoon(userId: string, expected: boolean) {
  for (let i = 0; i < 40; i++) {
    if ((await presenceService.isOnline([userId])).get(userId) === expected) return;
    await sleep(25);
  }
  throw new Error(`presence of ${userId} never became ${expected}`);
}

beforeAll(async () => {
  server = await startTestServer();
});

afterEach(() => {
  for (const s of sockets.splice(0)) s.disconnect();
});

afterAll(() => server.close());

describe("presence", () => {
  it("keeps a user online while any tab is open (multi-tab)", async () => {
    const [ana, ben] = await Promise.all([registerUser("Ana"), registerUser("Ben")]);
    const watcher = await as(ben);
    const { presences } = await call(watcher, "presence_subscribe", { userIds: [ana.id] });
    expect(presences[0]).toMatchObject({ userId: ana.id, online: false });

    const cameOnline = nextEvent(watcher, "presence_update", (p) => p.userId === ana.id && p.online === true);
    const tab1 = await as(ana);
    const tab2 = await as(ana);
    await cameOnline;

    // Closing one tab must not mark Ana offline.
    const noOffline = expectNoEvent(watcher, "presence_update", 400);
    tab1.disconnect();
    await noOffline;
    await onlineSoon(ana.id, true);

    // Closing the last tab does, with a last-seen timestamp.
    const wentOffline = nextEvent(watcher, "presence_update", (p) => p.userId === ana.id && p.online === false);
    tab2.disconnect();
    const update = await wentOffline;
    expect(update.lastSeenAt).not.toBeNull();
    const stored = await UserModel.findById(ana.id).lean();
    expect(stored?.lastSeenAt).toBeInstanceOf(Date);
  });

  it("respects privacy settings for online status and last seen", async () => {
    const [cara, dan, eve] = await Promise.all([registerUser("Cara"), registerUser("Dan"), registerUser("Eve")]);
    // Cara shows her status to contacts only, and Dan is her contact.
    await callRoute(updateSettings, { method: "PATCH", token: cara.token, body: { privacy: { online: "contacts", lastSeen: "nobody" } } });
    await callRoute(addContact, { method: "POST", token: cara.token, body: { userId: dan.id } });
    await as(cara);
    await onlineSoon(cara.id, true);

    const d = await as(dan);
    const e = await as(eve);
    const asContact = await call(d, "presence_subscribe", { userIds: [cara.id] });
    expect(asContact.presences[0]).toMatchObject({ online: true, lastSeenAt: null });
    const asStranger = await call(e, "presence_subscribe", { userIds: [cara.id] });
    expect(asStranger.presences[0]).toMatchObject({ online: null, lastSeenAt: null });
  });

  it("asks subscribers to re-subscribe when privacy changes", async () => {
    const [fay, gus] = await Promise.all([registerUser("Fay"), registerUser("Gus")]);
    const g = await as(gus);
    await call(g, "presence_subscribe", { userIds: [fay.id] });
    const invalidated = nextEvent(g, "presence_invalidate", (p) => p.userId === fay.id);
    await callRoute(updateSettings, { method: "PATCH", token: fay.token, body: { privacy: { online: "nobody" } } });
    await invalidated;
    const again = await call(g, "presence_subscribe", { userIds: [fay.id] });
    expect(again.presences[0]?.online).toBeNull();
  });

  it("marks users offline whose connections expired (crashed instance)", async () => {
    const hal = await registerUser("Hal");
    await presenceService.connect(hal.id, "ghost-socket-on-dead-instance");
    await onlineSoon(hal.id, true);
    // Simulate missed heartbeats by expiring the connection.
    const { getRedis } = await import("@/lib/redis/client");
    await getRedis().zadd(`cs:presence:sockets:${hal.id}`, Date.now() - 1, "ghost-socket-on-dead-instance");
    await getRedis().zadd("cs:presence:online", Date.now() - 1, hal.id);
    await getRedis().del("cs:presence:sweep-lock");
    expect(await presenceService.sweep("test")).toBeGreaterThanOrEqual(1);
    await onlineSoon(hal.id, false);
  });
});
