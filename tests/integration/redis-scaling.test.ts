import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import type { Redis } from "ioredis";
import { connectMongo, disconnectMongo } from "@/lib/database/mongoose";
import { createRedisClient } from "@/lib/redis/client";
import { RedisRateLimiter } from "@/lib/redis/rate-limiter";
import { rooms } from "@/server/socket/socket-rooms";
import { connect, createClient, createTestSession, startTestServer, waitFor, type TestServer } from "./helpers/test-server";

/**
 * Multi-instance behaviour needs a real Redis server.
 * Run with: TEST_REDIS_URL=redis://localhost:6379 npm run test:integration
 * (`docker compose up -d redis` provides one.)
 */
const REDIS_URL = process.env.TEST_REDIS_URL;

describe.skipIf(!REDIS_URL)("Redis-backed scaling", () => {
  const redisClients: Redis[] = [];
  let instanceA: TestServer;
  let instanceB: TestServer;

  const redis = (name: string) => {
    const client = createRedisClient(REDIS_URL!, name);
    redisClients.push(client);
    return client;
  };

  beforeAll(async () => {
    await connectMongo(inject("mongoUri"));
    const clients = [redis("a-pub"), redis("a-sub"), redis("b-pub"), redis("b-sub"), redis("cmd")];
    await Promise.all(clients.map((c) => c.connect()));
    instanceA = await startTestServer({ instanceId: "A", redisAdapter: { pub: clients[0]!, sub: clients[1]! } });
    instanceB = await startTestServer({ instanceId: "B", redisAdapter: { pub: clients[2]!, sub: clients[3]! } });
  });

  afterAll(async () => {
    await instanceA?.close();
    await instanceB?.close();
    await Promise.allSettled(redisClients.map((c) => c.quit()));
    await disconnectMongo();
  });

  it("delivers a broadcast from instance A to a user connected to instance B", async () => {
    const { token, userId } = await createTestSession();
    const socket = createClient(instanceB.url, { token });
    expect(await connect(socket)).toEqual({ ok: true });

    const received = waitFor<string>((done) => socket.once("session_expired", (p) => done(p.reason)));
    instanceA.io.to(rooms.user(userId)).emit("session_expired", { reason: "expired" });
    expect(await received).toBe("expired");
    socket.disconnect();
  });

  it("sees sockets on every instance when listing a room", async () => {
    const { token, userId } = await createTestSession();
    const onA = createClient(instanceA.url, { token });
    const onB = createClient(instanceB.url, { token });
    await Promise.all([connect(onA), connect(onB)]);

    const sockets = await instanceA.io.in(rooms.user(userId)).fetchSockets();
    expect(sockets).toHaveLength(2);
    onA.disconnect();
    onB.disconnect();
  });

  it("shares rate-limit counters between instances", async () => {
    const key = `test-${Date.now()}`;
    const limiterA = new RedisRateLimiter(redisClients[4]!, { prefix: "it", points: 2, windowMs: 5_000 });
    const limiterB = new RedisRateLimiter(redisClients[4]!, { prefix: "it", points: 2, windowMs: 5_000 });
    expect((await limiterA.consume(key)).allowed).toBe(true);
    expect((await limiterB.consume(key)).allowed).toBe(true);
    const third = await limiterA.consume(key);
    expect(third.allowed).toBe(false);
    expect(third.resetInMs).toBeGreaterThan(0);
  });
});
