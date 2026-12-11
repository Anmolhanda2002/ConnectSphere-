import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import RedisMock from "ioredis-mock";
import type { Redis } from "ioredis";
import { afterAll, beforeAll, inject } from "vitest";
import { connectMongo, disconnectMongo } from "@/lib/database/mongoose";
import { setRedisClients } from "@/lib/redis/client";

/**
 * Runs before every integration test file (each file has its own worker).
 * Configures the environment the services read through getEnv(), connects
 * to the shared in-memory MongoDB replica set and installs an in-process
 * Redis double. Multi-instance behaviour against a real Redis is covered by
 * redis-scaling.test.ts (TEST_REDIS_URL).
 */
export const TEST_SECRET = "integration-test-secret-integration-test-secret";

Object.assign(process.env, {
  NODE_ENV: "test",
  LOG_LEVEL: "silent",
  NEXT_PUBLIC_APP_URL: "http://app.test",
  MONGODB_URI: inject("mongoUri"),
  REDIS_URL: "redis://in-memory",
  SESSION_SECRET: TEST_SECRET,
  STORAGE_DRIVER: "local",
  LOCAL_STORAGE_DIR: mkdtempSync(path.join(tmpdir(), "cs-uploads-")),
  STUN_URLS: "stun:stun.example.test:3478",
  TURN_URL: "turn:turn.example.test:3478",
  TURN_USERNAME: "user",
  TURN_CREDENTIAL: "secret",
});

beforeAll(async () => {
  // Each file gets its own database so tests can't see each other's data.
  const uri = new URL(inject("mongoUri"));
  uri.pathname = `/cs-${randomUUID().slice(0, 12)}`;
  await connectMongo(uri.toString());
  const mongoose = (await import("mongoose")).default;
  await mongoose.connection.dropDatabase();
  for (const model of Object.values(mongoose.models)) await model.syncIndexes();

  const command = new RedisMock() as unknown as Redis;
  setRedisClients({ command, pub: command, sub: command });
});

afterAll(async () => {
  setRedisClients(null);
  await disconnectMongo();
});
