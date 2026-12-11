import { Redis, type RedisOptions } from "ioredis";
import type { Logger } from "pino";
import { globalSingleton } from "@/lib/global-singleton";

/**
 * Redis usage in ConnectSphere:
 *  - `command`: general commands (rate limiting, presence, caching).
 *  - `pub` / `sub`: dedicated connections for the Socket.IO Redis adapter.
 *    A subscribed connection cannot issue normal commands, so it is separate.
 *
 * Redis is never the source of truth for messages — MongoDB is.
 */
export interface RedisClients {
  command: Redis;
  pub: Redis;
  sub: Redis;
}

interface RedisState {
  clients: RedisClients | null;
}

const state = globalSingleton<RedisState>("redis", () => ({ clients: null }));

export function createRedisClient(url: string, name: string, logger?: Logger, overrides: RedisOptions = {}): Redis {
  const client = new Redis(url, {
    connectionName: `connectsphere:${name}`,
    // ioredis 6 defaults to RESP3, but @socket.io/redis-adapter 8.x parses
    // RESP2 replies (e.g. PUBSUB NUMSUB arrays). Keep every client on RESP2.
    protocol: 2,
    lazyConnect: true,
    enableReadyCheck: true,
    maxRetriesPerRequest: 3,
    retryStrategy: (attempt) => Math.min(attempt * 200, 5_000),
    ...overrides,
  });
  client.on("error", (error) => logger?.error({ err: error, redis: name }, "Redis connection error"));
  client.on("reconnecting", () => logger?.warn({ redis: name }, "Redis reconnecting"));
  return client;
}

/** Connects the shared Redis clients. Safe to call more than once. */
export async function connectRedis(url: string, logger?: Logger): Promise<RedisClients> {
  if (state.clients) return state.clients;
  const command = createRedisClient(url, "command", logger);
  const pub = createRedisClient(url, "adapter-pub", logger);
  const sub = createRedisClient(url, "adapter-sub", logger);
  try {
    await Promise.all([command.connect(), pub.connect(), sub.connect()]);
  } catch (error) {
    command.disconnect();
    pub.disconnect();
    sub.disconnect();
    throw error;
  }
  state.clients = { command, pub, sub };
  return state.clients;
}

/** Test/tooling hook: use externally created clients (e.g. an in-memory Redis double). */
export function setRedisClients(clients: RedisClients | null): void {
  state.clients = clients;
}

/** Returns the shared command client. Throws if `connectRedis` has not run. */
export function getRedis(): Redis {
  if (!state.clients) throw new Error("Redis has not been connected yet");
  return state.clients.command;
}

export async function disconnectRedis(): Promise<void> {
  const clients = state.clients;
  state.clients = null;
  if (!clients) return;
  await Promise.allSettled([clients.command.quit(), clients.pub.quit(), clients.sub.quit()]);
}

export async function pingRedis(client: Redis = getRedis()): Promise<void> {
  const reply = await client.ping();
  if (reply !== "PONG") throw new Error(`Unexpected Redis PING reply: ${reply}`);
}
