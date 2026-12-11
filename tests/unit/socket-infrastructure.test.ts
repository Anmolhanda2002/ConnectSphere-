import { describe, expect, it } from "vitest";
import { MemoryRateLimiter } from "@/lib/redis/rate-limiter";
import { getReadiness } from "@/server/http/health";
import { isOriginAllowed } from "@/server/http/origin";
import { rooms } from "@/server/socket/socket-rooms";
import { CLIENT_EVENTS } from "@/types/socket";

describe("origin allowlist", () => {
  const allowed = ["https://chat.example.com"];

  it("accepts listed origins and requests without an Origin header", () => {
    expect(isOriginAllowed("https://chat.example.com", allowed)).toBe(true);
    expect(isOriginAllowed(undefined, allowed)).toBe(true);
  });

  it("rejects other origins, look-alikes and the opaque 'null' origin", () => {
    expect(isOriginAllowed("https://evil.example", allowed)).toBe(false);
    expect(isOriginAllowed("https://chat.example.com.evil.example", allowed)).toBe(false);
    expect(isOriginAllowed("http://chat.example.com", allowed)).toBe(false);
    expect(isOriginAllowed("null", allowed)).toBe(false);
  });
});

describe("rooms", () => {
  it("namespaces room names by kind", () => {
    expect(rooms.user("u1")).toBe("user:u1");
    expect(rooms.session("s1")).toBe("session:s1");
    expect(rooms.conversation("c1")).toBe("conversation:c1");
  });
});

describe("event contract", () => {
  it("allowlists only snake_case event names", () => {
    for (const event of CLIENT_EVENTS) expect(event).toMatch(/^[a-z]+(_[a-z]+)*$/);
  });
});

describe("MemoryRateLimiter", () => {
  it("allows up to the budget within a window and resets afterwards", async () => {
    let now = 0;
    const limiter = new MemoryRateLimiter({ prefix: "t", points: 2, windowMs: 1_000 }, () => now);

    expect((await limiter.consume("k")).allowed).toBe(true);
    expect((await limiter.consume("k")).remaining).toBe(0);
    const blocked = await limiter.consume("k");
    expect(blocked.allowed).toBe(false);
    expect(blocked.resetInMs).toBe(1_000);

    expect((await limiter.consume("other")).allowed).toBe(true);

    now = 1_000;
    expect((await limiter.consume("k")).allowed).toBe(true);
  });
});

describe("getReadiness", () => {
  it("is ready when every check passes", async () => {
    const report = await getReadiness({ a: async () => {}, b: async () => {} }, { draining: false, instanceId: "i" });
    expect(report.status).toBe("ready");
    expect(report.checks.a?.ok).toBe(true);
  });

  it("reports the failing dependency", async () => {
    const report = await getReadiness(
      {
        a: async () => {},
        b: async () => {
          throw new Error("connection refused");
        },
      },
      { draining: false, instanceId: "i" },
    );
    expect(report.status).toBe("not_ready");
    expect(report.checks.b).toMatchObject({ ok: false, error: "connection refused" });
  });

  it("reports draining during shutdown even if dependencies are healthy", async () => {
    const report = await getReadiness({ a: async () => {} }, { draining: true, instanceId: "i" });
    expect(report.status).toBe("draining");
  });
});
