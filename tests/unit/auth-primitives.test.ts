import { describe, expect, it } from "vitest";
import { getSessionCookieName, readCookie } from "@/lib/auth/session-cookie";
import { generateSessionToken, hashSessionToken, isWellFormedSessionToken } from "@/lib/auth/session-token";

describe("session tokens", () => {
  it("generates unique, well-formed 256-bit tokens", () => {
    const tokens = new Set(Array.from({ length: 200 }, generateSessionToken));
    expect(tokens.size).toBe(200);
    for (const token of tokens) expect(isWellFormedSessionToken(token)).toBe(true);
  });

  it("hashes deterministically per secret", () => {
    const token = generateSessionToken();
    const a = hashSessionToken(token, "secret-one-secret-one-secret-one!");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSessionToken(token, "secret-one-secret-one-secret-one!")).toBe(a);
    expect(hashSessionToken(token, "secret-two-secret-two-secret-two!")).not.toBe(a);
  });

  it("rejects malformed tokens", () => {
    expect(isWellFormedSessionToken("")).toBe(false);
    expect(isWellFormedSessionToken("abc")).toBe(false);
    expect(isWellFormedSessionToken(`${"a".repeat(42)}$`)).toBe(false);
    expect(isWellFormedSessionToken('{"$ne":null}')).toBe(false);
  });
});

describe("session cookie", () => {
  it("uses the __Secure- prefix on HTTPS", () => {
    expect(getSessionCookieName(true)).toBe("__Secure-cs_session");
    expect(getSessionCookieName(false)).toBe("cs_session");
  });

  it("reads one cookie from a header", () => {
    expect(readCookie("a=1; cs_session=tok; b=2", "cs_session")).toBe("tok");
    expect(readCookie("cs_session=", "cs_session")).toBeUndefined();
    expect(readCookie(undefined, "cs_session")).toBeUndefined();
  });
});
