import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as changePassword } from "@/app/api/auth/change-password/route";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as resetPassword } from "@/app/api/auth/reset-password/route";
import { DELETE as revokeOthers, GET as listSessions } from "@/app/api/auth/sessions/route";
import { POST as verifyEmail } from "@/app/api/auth/verify-email/route";
import { POST as deactivate } from "@/app/api/me/deactivate/route";
import { DELETE as deleteAccount, GET as me, PATCH as updateMe } from "@/app/api/me/route";
import { GET as searchUsers } from "@/app/api/users/search/route";
import { UserModel } from "@/server/models/user.model";
import { getMailOutbox } from "@/server/services/mail.service";
import { callRoute, COOKIE_NAME, connect, createClient, startTestServer, type TestServer } from "./helpers/test-server";

let server: TestServer;

function cookieToken(headers: Headers): string {
  const match = headers.get("set-cookie")?.match(new RegExp(`${COOKIE_NAME}=([^;]*)`));
  return match?.[1] ?? "";
}

function lastLink(kind: "verify-email" | "reset-password"): string {
  const mail = [...getMailOutbox()].reverse().find((m) => m.text.includes(`/${kind}?token=`));
  return mail!.text.match(/token=([A-Za-z0-9_-]{43})/)![1]!;
}

let seq = 0;
function newAccount() {
  seq += 1;
  const id = `${Date.now() % 1e6}${seq}`;
  return { name: "Nora Quinn", username: `nora${id}`, email: `nora${id}@example.test`, password: "Sup3rSecret" };
}

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(() => server.close());

describe("registration and login", () => {
  it("registers, sets a secure session cookie, and never stores the plain password", async () => {
    const account = newAccount();
    const res = await callRoute(register, { method: "POST", body: account });
    expect(res.status).toBe(201);
    expect(res.json.user).toMatchObject({ username: account.username, emailVerified: false });
    const setCookie = res.headers.get("set-cookie")!;
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);

    const stored = await UserModel.findOne({ email: account.email }).select("+passwordHash").lean();
    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(stored?.passwordHash).not.toContain(account.password);

    const token = cookieToken(res.headers);
    const profile = await callRoute(me, { token });
    expect(profile.json.user.email).toBe(account.email);
  });

  it("rejects duplicates and weak input", async () => {
    const account = newAccount();
    await callRoute(register, { method: "POST", body: account });
    expect((await callRoute(register, { method: "POST", body: { ...account, username: `${account.username}x` } })).status).toBe(409);
    const weak = await callRoute(register, { method: "POST", body: { ...newAccount(), password: "short" } });
    expect(weak.status).toBe(400);
    expect(weak.json.error.fieldErrors.password).toBeDefined();
  });

  it("logs in by e-mail or username and rejects wrong passwords with one generic message", async () => {
    const account = newAccount();
    await callRoute(register, { method: "POST", body: account });
    expect((await callRoute(login, { method: "POST", body: { identifier: account.email, password: account.password } })).status).toBe(200);
    expect((await callRoute(login, { method: "POST", body: { identifier: account.username, password: account.password } })).status).toBe(200);
    const wrong = await callRoute(login, { method: "POST", body: { identifier: account.email, password: "Wrong12345" } });
    const unknown = await callRoute(login, { method: "POST", body: { identifier: "nobody@example.test", password: "Wrong12345" } });
    expect(wrong.status).toBe(401);
    expect(unknown.json.error.message).toBe(wrong.json.error.message);
  });

  it("rate-limits repeated failed logins for one account", async () => {
    const account = newAccount();
    await callRoute(register, { method: "POST", body: account });
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++) {
      statuses.push((await callRoute(login, { method: "POST", body: { identifier: account.email, password: "Nope123456" } })).status);
    }
    expect(statuses.slice(0, 8).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it("blocks cross-site form posts (CSRF origin check)", async () => {
    const res = await callRoute(login, { method: "POST", origin: "https://evil.example", body: { identifier: "a", password: "b" } });
    expect(res.status).toBe(403);
    const noOrigin = await callRoute(login, { method: "POST", origin: null, body: { identifier: "a", password: "b" } });
    expect(noOrigin.status).toBe(403);
  });

  it("logs out by revoking the session (cookie no longer works, sockets refused)", async () => {
    const account = newAccount();
    const res = await callRoute(register, { method: "POST", body: account });
    const token = cookieToken(res.headers);
    await callRoute(logout, { method: "POST", token });
    expect((await callRoute(me, { token })).status).toBe(401);
    const socket = createClient(server.url, { token });
    expect(await connect(socket)).toMatchObject({ ok: false, code: "UNAUTHORIZED" });
  });
});

describe("e-mail verification and password reset", () => {
  it("verifies the e-mail address with a single-use link", async () => {
    const account = newAccount();
    const res = await callRoute(register, { method: "POST", body: account });
    const token = lastLink("verify-email");
    expect((await callRoute(verifyEmail, { method: "POST", body: { token } })).status).toBe(200);
    expect((await callRoute(verifyEmail, { method: "POST", body: { token } })).status).toBe(400);
    const profile = await callRoute(me, { token: cookieToken(res.headers) });
    expect(profile.json.user.emailVerified).toBe(true);
  });

  it("resets a forgotten password and signs out every device", async () => {
    const account = newAccount();
    const reg = await callRoute(register, { method: "POST", body: account });
    const oldSession = cookieToken(reg.headers);

    const unknown = await callRoute(forgotPassword, { method: "POST", body: { email: "ghost@example.test" } });
    expect(unknown.status).toBe(200); // no account enumeration
    await callRoute(forgotPassword, { method: "POST", body: { email: account.email } });
    const token = lastLink("reset-password");

    expect((await callRoute(resetPassword, { method: "POST", body: { token, password: "BrandNew123" } })).status).toBe(200);
    expect((await callRoute(me, { token: oldSession })).status).toBe(401);
    expect((await callRoute(login, { method: "POST", body: { identifier: account.email, password: "BrandNew123" } })).status).toBe(200);
    expect((await callRoute(resetPassword, { method: "POST", body: { token, password: "Another123" } })).status).toBe(400);
  });

  it("changes the password and revokes other sessions but keeps the current one", async () => {
    const account = newAccount();
    const first = cookieToken((await callRoute(register, { method: "POST", body: account })).headers);
    const second = cookieToken(
      (await callRoute(login, { method: "POST", body: { identifier: account.email, password: account.password } })).headers,
    );
    const sessions = await callRoute(listSessions, { token: first });
    expect(sessions.json.sessions).toHaveLength(2);

    const wrong = await callRoute(changePassword, { method: "POST", token: first, body: { currentPassword: "nope", newPassword: "Changed123" } });
    expect(wrong.status).toBe(400);
    await callRoute(changePassword, { method: "POST", token: first, body: { currentPassword: account.password, newPassword: "Changed123" } });
    expect((await callRoute(me, { token: first })).status).toBe(200);
    expect((await callRoute(me, { token: second })).status).toBe(401);

    const third = cookieToken((await callRoute(login, { method: "POST", body: { identifier: account.email, password: "Changed123" } })).headers);
    expect((await callRoute(revokeOthers, { method: "DELETE", token: third })).json.revoked).toBe(1);
  });
});

describe("profile and account lifecycle", () => {
  it("updates the profile with validated fields", async () => {
    const account = newAccount();
    const token = cookieToken((await callRoute(register, { method: "POST", body: account })).headers);
    const res = await callRoute(updateMe, { method: "PATCH", token, body: { bio: "Coffee & code", statusMessage: "Busy" } });
    expect(res.json.user).toMatchObject({ bio: "Coffee & code", statusMessage: "Busy" });
    const bad = await callRoute(updateMe, { method: "PATCH", token, body: { username: "no spaces allowed" } });
    expect(bad.status).toBe(400);
  });

  it("deactivates (hidden from search) and reactivates on next login", async () => {
    const target = newAccount();
    const searcher = newAccount();
    const targetToken = cookieToken((await callRoute(register, { method: "POST", body: target })).headers);
    const searcherToken = cookieToken((await callRoute(register, { method: "POST", body: searcher })).headers);
    await callRoute(deactivate, { method: "POST", token: targetToken, body: { password: target.password } });
    const hidden = await callRoute(searchUsers, { token: searcherToken, path: `/api/users/search?q=${target.username}` });
    expect(hidden.json.users).toHaveLength(0);

    await callRoute(login, { method: "POST", body: { identifier: target.email, password: target.password } });
    const visible = await callRoute(searchUsers, { token: searcherToken, path: `/api/users/search?q=${target.username}` });
    expect(visible.json.users).toHaveLength(1);
  });

  it("deletes the account and erases personal data", async () => {
    const account = newAccount();
    const token = cookieToken((await callRoute(register, { method: "POST", body: account })).headers);
    expect((await callRoute(deleteAccount, { method: "DELETE", token, body: { password: "wrong" } })).status).toBe(400);
    expect((await callRoute(deleteAccount, { method: "DELETE", token, body: { password: account.password } })).status).toBe(200);
    const stored = await UserModel.findOne({ username: `deleted_${(await UserModel.findOne({ deletedAt: { $ne: null } }).lean())?._id}` }).lean();
    expect(stored?.email).toMatch(/@invalid\.local$/);
    expect((await callRoute(login, { method: "POST", body: { identifier: account.email, password: account.password } })).status).toBe(401);
  });
});
