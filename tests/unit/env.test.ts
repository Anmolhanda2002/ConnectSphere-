import { describe, expect, it } from "vitest";
import { EnvValidationError, parseEnv } from "@/server/config/env";

const base = {
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  MONGODB_URI: "mongodb://localhost:27017/connectsphere",
  REDIS_URL: "redis://localhost:6379",
  SESSION_SECRET: "a".repeat(48),
};

describe("parseEnv", () => {
  it("applies defaults and derives helper fields", () => {
    const env = parseEnv(base);
    expect(env.NODE_ENV).toBe("development");
    expect(env.PORT).toBe(3000);
    expect(env.isSecureOrigin).toBe(false);
    expect(env.allowedOrigins).toEqual(["http://localhost:3000"]);
    expect(env.INSTANCE_ID).toMatch(/-\d+$/);
  });

  it("treats empty strings as unset", () => {
    const env = parseEnv({ ...base, PORT: "", NEXT_PUBLIC_SOCKET_URL: "", SMTP_PORT: "" });
    expect(env.PORT).toBe(3000);
    expect(env.NEXT_PUBLIC_SOCKET_URL).toBeUndefined();
    expect(env.SMTP_PORT).toBeUndefined();
  });

  it("normalises and de-duplicates CORS origins", () => {
    const env = parseEnv({
      ...base,
      NEXT_PUBLIC_APP_URL: "https://chat.example.com",
      CORS_ORIGINS: "https://chat.example.com/, https://admin.example.com ,",
    });
    expect(env.allowedOrigins).toEqual(["https://chat.example.com", "https://admin.example.com"]);
    expect(env.isSecureOrigin).toBe(true);
  });

  it("rejects a short session secret", () => {
    expect(() => parseEnv({ ...base, SESSION_SECRET: "short" })).toThrow(EnvValidationError);
  });

  it("rejects the placeholder secret in production", () => {
    expect(() =>
      parseEnv({ ...base, NODE_ENV: "production", SESSION_SECRET: "change-me-change-me-change-me-change-me" }),
    ).toThrow(/placeholder/);
  });

  it("reports every missing required variable at once", () => {
    try {
      parseEnv({});
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EnvValidationError);
      const issues = (error as EnvValidationError).issues.join("\n");
      for (const key of ["NEXT_PUBLIC_APP_URL", "MONGODB_URI", "REDIS_URL", "SESSION_SECRET"]) {
        expect(issues).toContain(key);
      }
    }
  });

  it("rejects malformed origins", () => {
    expect(() => parseEnv({ ...base, CORS_ORIGINS: "not a url" })).toThrow(/Invalid origin/);
  });
});
