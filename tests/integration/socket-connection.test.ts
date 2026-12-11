import { afterAll, afterEach, beforeAll, describe, expect, inject, it } from "vitest";
import { connectMongo, disconnectMongo } from "@/lib/database/mongoose";
import { generateSessionToken, hashSessionToken } from "@/lib/auth/session-token";
import { emitWithAck } from "@/lib/socket/socket-ack";
import type { AppClientSocket } from "@/lib/socket/socket-events";
import { MemoryRateLimiter } from "@/lib/redis/rate-limiter";
import { SessionModel } from "@/server/models/session.model";
import { rooms } from "@/server/socket/socket-rooms";
import {
  TEST_SECRET,
  connect,
  createClient,
  createTestSession,
  sessions,
  startTestServer,
  waitFor,
  type TestServer,
} from "./helpers/test-server";

let server: TestServer;
const clients: AppClientSocket[] = [];

function client(options: Parameters<typeof createClient>[1] = {}) {
  const socket = createClient(server.url, options);
  clients.push(socket);
  return socket;
}

beforeAll(async () => {
  await connectMongo(inject("mongoUri"));
  await SessionModel.syncIndexes();
  server = await startTestServer({ register: true });
});

afterEach(() => {
  for (const socket of clients.splice(0)) socket.disconnect();
});

afterAll(async () => {
  await server.close();
  await disconnectMongo();
});

describe("handshake authentication", () => {
  it("rejects a connection without a session cookie", async () => {
    const result = await connect(client());
    expect(result).toEqual({ ok: false, message: "Authentication required", code: "UNAUTHORIZED" });
  });

  it("rejects an unknown session token", async () => {
    const result = await connect(client({ token: generateSessionToken() }));
    expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
  });

  it("rejects a malformed token without querying the database", async () => {
    const result = await connect(client({ token: "not-a-real-token" }));
    expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
  });

  it("rejects a revoked session", async () => {
    const { token, sessionId } = await createTestSession();
    await sessions.revokeSession(sessionId);
    const result = await connect(client({ token }));
    expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
  });

  it("rejects an expired session that the TTL monitor has not removed yet", async () => {
    const token = generateSessionToken();
    await SessionModel.create({
      userId: "64b000000000000000000001",
      tokenHash: hashSessionToken(token, TEST_SECRET),
      expiresAt: new Date(Date.now() - 1_000),
    });
    const result = await connect(client({ token }));
    expect(result).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
  });

  it("rejects a valid session from a disallowed origin (cross-site WebSocket hijacking)", async () => {
    const { token } = await createTestSession();
    const ws = await connect(client({ token, origin: "https://evil.example", transports: ["websocket"] }));
    const polling = await connect(client({ token, origin: "https://evil.example", transports: ["polling"] }));
    expect(ws.ok).toBe(false);
    expect(polling.ok).toBe(false);
  });

  it("accepts a valid session over both transports", async () => {
    const { token } = await createTestSession();
    expect(await connect(client({ token, transports: ["websocket"] }))).toEqual({ ok: true });
    expect(await connect(client({ token, transports: ["polling"] }))).toEqual({ ok: true });
  });

  it("derives identity from the session and ignores identity claimed by the client", async () => {
    const { token, userId } = await createTestSession();
    const socket = client({ token, auth: { userId: "64b0000000000000000000ff", sessionId: "forged" } });
    await connect(socket);

    const [serverSocket] = await server.io.in(rooms.user(userId)).fetchSockets();
    expect(serverSocket?.data.userId).toBe(userId);
    expect(await server.io.in(rooms.user("64b0000000000000000000ff")).fetchSockets()).toHaveLength(0);
  });
});

describe("server-controlled rooms", () => {
  it("joins the user and session rooms on connect, for every tab", async () => {
    const { token, userId, sessionId } = await createTestSession();
    await connect(client({ token }));
    await connect(client({ token }));

    await waitFor<void>((done) => {
      const check = async () => {
        if ((await server.io.in(rooms.user(userId)).fetchSockets()).length === 2) done();
        else setTimeout(check, 20);
      };
      void check();
    });
    expect(await server.io.in(rooms.session(sessionId)).fetchSockets()).toHaveLength(2);
  });

  it("delivers a user-room broadcast to all of that user's connections only", async () => {
    const alice = await createTestSession();
    const bob = await createTestSession();
    const aliceTab1 = client({ token: alice.token });
    const aliceTab2 = client({ token: alice.token });
    const bobTab = client({ token: bob.token });
    await Promise.all([connect(aliceTab1), connect(aliceTab2), connect(bobTab)]);

    const received: string[] = [];
    aliceTab1.on("session_expired", () => received.push("alice-1"));
    aliceTab2.on("session_expired", () => received.push("alice-2"));
    bobTab.on("session_expired", () => received.push("bob"));

    server.io.to(rooms.user(alice.userId)).emit("session_expired", { reason: "expired" });
    await new Promise((r) => setTimeout(r, 150));
    expect(received.sort()).toEqual(["alice-1", "alice-2"]);
  });
});

describe("event handling", () => {
  it("answers system_ping with an acknowledgement", async () => {
    const { token } = await createTestSession();
    const socket = client({ token });
    await connect(socket);

    const sentAt = Date.now();
    const response = await emitWithAck(socket, "system_ping", { sentAt });
    expect(response).toMatchObject({ ok: true, data: { sentAt, instanceId: "test-instance" } });
  });

  it("rejects an invalid payload with field errors", async () => {
    const { token } = await createTestSession();
    const socket = client({ token });
    await connect(socket);

    const response = await emitWithAck(socket, "system_ping", { sentAt: "yesterday" } as never);
    expect(response.ok).toBe(false);
    if (!response.ok) {
      expect(response.error.code).toBe("VALIDATION_ERROR");
      expect(response.error.fieldErrors).toHaveProperty("sentAt");
    }
  });

  it("refuses events outside the contract, such as client-requested room joins", async () => {
    const { token, userId } = await createTestSession();
    const socket = client({ token });
    await connect(socket);

    const untyped = socket as unknown as {
      timeout: (ms: number) => { emitWithAck: (event: string, payload: unknown) => Promise<unknown> };
    };
    const response = await untyped.timeout(2_000).emitWithAck("join", { room: rooms.user("someone-else") });
    expect(response).toEqual({ ok: false, error: { code: "UNKNOWN_EVENT", message: "Unsupported event" } });

    const [serverSocket] = await server.io.in(rooms.user(userId)).fetchSockets();
    expect([...(serverSocket?.rooms ?? [])].some((room) => room.includes("someone-else"))).toBe(false);
  });
});

describe("rate limiting", () => {
  it("limits events per user across all of the user's connections", async () => {
    const limited = await startTestServer({
      rateLimiter: new MemoryRateLimiter({ prefix: "t", points: 3, windowMs: 60_000 }),
      instanceId: "limited",
      register: false,
    });
    try {
      const { token } = await createTestSession();
      const tab1 = createClient(limited.url, { token });
      const tab2 = createClient(limited.url, { token });
      clients.push(tab1, tab2);
      await Promise.all([connect(tab1), connect(tab2)]);

      const results = [];
      for (const socket of [tab1, tab2, tab1, tab2]) {
        results.push(await emitWithAck(socket, "system_ping", { sentAt: 1 }));
      }
      expect(results.slice(0, 3).every((r) => r.ok)).toBe(true);
      expect(results[3]).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    } finally {
      await limited.close();
    }
  });
});

describe("session lifecycle", () => {
  it("disconnects every socket of a session when it is revoked", async () => {
    const { token, sessionId } = await createTestSession();
    const tab1 = client({ token });
    const tab2 = client({ token });
    await Promise.all([connect(tab1), connect(tab2)]);

    const notified = Promise.all(
      [tab1, tab2].map((socket) => waitFor<string>((done) => socket.once("session_expired", (p) => done(p.reason)))),
    );
    const disconnected = Promise.all(
      [tab1, tab2].map((socket) => waitFor<string>((done) => socket.once("disconnect", done))),
    );

    await sessions.revokeSession(sessionId);
    expect(await notified).toEqual(["revoked", "revoked"]);
    expect(await disconnected).toEqual(["io server disconnect", "io server disconnect"]);
  });

  it("disconnects a socket when its session expires", async () => {
    const { token, sessionId } = await createTestSession();
    // Shorten the session so it expires mid-connection.
    await SessionModel.updateOne({ _id: sessionId }, { $set: { expiresAt: new Date(Date.now() + 600) } });

    const socket = client({ token });
    expect(await connect(socket)).toEqual({ ok: true });
    const reason = await waitFor<string>((done) => socket.once("session_expired", (p) => done(p.reason)), 3_000);
    expect(reason).toBe("expired");
  });
});
