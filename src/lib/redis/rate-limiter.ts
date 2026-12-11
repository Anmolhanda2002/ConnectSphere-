import type { Redis } from "ioredis";
import { REDIS_KEY_PREFIX } from "@/server/config/constants";

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Milliseconds until the current window resets. */
  resetInMs: number;
}

export interface RateLimiter {
  consume(key: string, cost?: number): Promise<RateLimitResult>;
}

export interface FixedWindowOptions {
  points: number;
  windowMs: number;
  /** Namespaces keys so different limiters never collide. */
  prefix: string;
}

/**
 * Atomic fixed-window counter. INCRBY and PEXPIRE run in one script so a
 * crash between them can never leave a key without an expiry.
 */
const FIXED_WINDOW_SCRIPT = `
local current = redis.call("INCRBY", KEYS[1], ARGV[1])
if current == tonumber(ARGV[1]) then
  redis.call("PEXPIRE", KEYS[1], ARGV[2])
end
local ttl = redis.call("PTTL", KEYS[1])
return { current, ttl }
`;

/** Distributed limiter: all application instances share the same counters. */
export class RedisRateLimiter implements RateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly options: FixedWindowOptions,
  ) {}

  async consume(key: string, cost = 1): Promise<RateLimitResult> {
    const redisKey = `${REDIS_KEY_PREFIX}rl:${this.options.prefix}:${key}`;
    const [count, ttl] = (await this.redis.eval(
      FIXED_WINDOW_SCRIPT,
      1,
      redisKey,
      cost,
      this.options.windowMs,
    )) as [number, number];
    return {
      allowed: count <= this.options.points,
      remaining: Math.max(0, this.options.points - count),
      resetInMs: ttl > 0 ? ttl : this.options.windowMs,
    };
  }
}

/**
 * Single-process limiter with the same semantics. Only suitable for tests
 * and tooling — production always uses {@link RedisRateLimiter}.
 */
export class MemoryRateLimiter implements RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly options: FixedWindowOptions,
    private readonly now: () => number = Date.now,
  ) {}

  async consume(key: string, cost = 1): Promise<RateLimitResult> {
    const now = this.now();
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + this.options.windowMs };
      this.windows.set(key, window);
    }
    window.count += cost;
    return {
      allowed: window.count <= this.options.points,
      remaining: Math.max(0, this.options.points - window.count),
      resetInMs: window.resetAt - now,
    };
  }
}
