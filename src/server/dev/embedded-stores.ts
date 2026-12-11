/**
 * Local-development stand-ins for MongoDB and Redis, enabled by setting
 * `MONGODB_URI=memory` and/or `REDIS_URL=memory` (development only).
 *
 *  - MongoDB: an embedded single-node replica set (mongodb-memory-server)
 *    whose data lives in `.data/mongo`, so accounts and messages survive restarts.
 *  - Redis: an in-process double (ioredis-mock). It never opens a network
 *    connection, so it cannot touch any Redis server already on this machine.
 *    Presence, rate limits and socket fan-out work within this one process.
 *
 * Production must use real MongoDB and Redis (see docker-compose.yml).
 */
import { mkdirSync } from "node:fs";
import path from "node:path";

export const MEMORY = "memory";

export function wantsEmbeddedStores(): boolean {
  return process.env.MONGODB_URI === MEMORY || process.env.REDIS_URL === MEMORY;
}

export async function startEmbeddedStores(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("MONGODB_URI/REDIS_URL=memory is for development only; configure real MongoDB and Redis.");
  }

  if (process.env.MONGODB_URI === MEMORY) {
    const { MongoMemoryReplSet } = await import("mongodb-memory-server");
    const dbPath = path.join(process.cwd(), ".data", "mongo");
    mkdirSync(dbPath, { recursive: true });
    const port = Number(process.env.DEV_MONGO_PORT ?? 27117);
    console.log(`Embedded MongoDB: data in ${path.relative(process.cwd(), dbPath)}, port ${port}`);
    const replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, name: "cs-dev", storageEngine: "wiredTiger" },
      // A fixed port keeps the stored replica-set config valid across restarts.
      instanceOpts: [{ dbPath, port, storageEngine: "wiredTiger" }],
    });
    process.env.MONGODB_URI = replSet.getUri("connectsphere");
  }

  if (process.env.REDIS_URL === MEMORY) {
    const { default: RedisMock } = await import("ioredis-mock");
    const { setRedisClients } = await import("@/lib/redis/client");
    const command = new RedisMock();
    const pub = new RedisMock();
    setRedisClients({ command, pub, sub: pub.duplicate() } as never);
    console.log("In-process Redis: no Redis server is used");
    // Env validation still needs a value; the clients above are used instead.
    process.env.REDIS_URL = "redis://in-process";
  }
}
