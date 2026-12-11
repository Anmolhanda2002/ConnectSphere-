import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Types } from "mongoose";
import { NextRequest } from "next/server";
import pino from "pino";
import type { Redis } from "ioredis";
import { getSessionCookieName } from "@/lib/auth/session-cookie";
import { emitWithAck } from "@/lib/socket/socket-ack";
import { createSocketClient } from "@/lib/socket/socket-client";
import type { AppClientSocket } from "@/lib/socket/socket-events";
import { MemoryRateLimiter, type RateLimiter } from "@/lib/redis/rate-limiter";
import { authService } from "@/server/services/auth.service";
import { createSessionService } from "@/server/services/session.service";
import { setSocketServer } from "@/server/socket/socket-registry";
import { createSocketServer } from "@/server/socket/socket-server";
import type { AppServer } from "@/server/socket/socket-events";
import type { ClientEventName, ClientEventPayload, ServerToClientEvents } from "@/types/socket";

export const TEST_SECRET = "integration-test-secret-integration-test-secret";
export const TEST_ORIGIN = "http://app.test";
export const COOKIE_NAME = getSessionCookieName(false);
export const sessions = createSessionService(TEST_SECRET);
export const silentLogger = pino({ level: "silent" });

export interface TestServer {
  url: string;
  io: AppServer;
  httpServer: HttpServer;
  close: () => Promise<void>;
}

export interface StartTestServerOptions {
  rateLimiter?: RateLimiter;
  redisAdapter?: { pub: Redis; sub: Redis };
  instanceId?: string;
  /** Register as the process-wide server so services can emit (default true). */
  register?: boolean;
}

/** Boots the real Socket.IO server (without Next.js) on a random port. */
export async function startTestServer(options: StartTestServerOptions = {}): Promise<TestServer> {
  const register = options.register ?? true;
  const httpServer = createServer((_req, res) => res.writeHead(404).end());
  const io = createSocketServer({
    httpServer,
    allowedOrigins: [TEST_ORIGIN],
    instanceId: options.instanceId ?? "test-instance",
    logger: silentLogger,
    rateLimiter: options.rateLimiter ?? new MemoryRateLimiter({ prefix: "t", points: 10_000, windowMs: 10_000 }),
    auth: { sessionCookieName: COOKIE_NAME, resolveSession: (token) => sessions.resolveSession(token) },
    redisAdapter: options.redisAdapter,
  });
  if (register) setSocketServer(io);

  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  const { port } = httpServer.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    io,
    httpServer,
    close: () =>
      new Promise<void>((resolve) => {
        if (register) setSocketServer(null);
        io.close(() => resolve());
      }),
  };
}

export async function createTestSession(options: { ttlDays?: number; userId?: string } = {}) {
  const userId = options.userId ?? new Types.ObjectId().toString();
  const created = await sessions.createSession({ userId, ttlDays: options.ttlDays ?? 1 });
  return { userId, token: created.token, sessionId: created.session.id };
}

let counter = 0;

export interface TestUser {
  id: string;
  name: string;
  username: string;
  email: string;
  password: string;
  token: string;
  sessionId: string;
}

/** Registers a real user through the auth service and returns a session token. */
export async function registerUser(name = "Test User"): Promise<TestUser> {
  counter += 1;
  const username = `${name.toLowerCase().replace(/[^a-z0-9]/g, "")}${counter}${Date.now() % 100000}`;
  const email = `${username}@example.test`;
  const password = "Password123";
  const { user, session } = await authService.register({ name, username, email, password }, { ip: "127.0.0.1", userAgent: "vitest" });
  return { id: user.id, name, username, email, password, token: session!.token, sessionId: session!.session.id };
}

export interface ConnectOptions {
  token?: string;
  origin?: string;
  auth?: Record<string, unknown>;
  transports?: ("websocket" | "polling")[];
}

/** Creates a client socket the way a browser on TEST_ORIGIN would. */
export function createClient(url: string, options: ConnectOptions = {}): AppClientSocket {
  const headers: Record<string, string> = { origin: options.origin ?? TEST_ORIGIN };
  if (options.token) headers.cookie = `${COOKIE_NAME}=${options.token}`;
  const socket = createSocketClient({ url, extraHeaders: headers, transports: options.transports ?? ["websocket"] });
  socket.io.opts.reconnection = false;
  if (options.auth) socket.auth = options.auth;
  return socket;
}

export type ConnectResult = { ok: true } | { ok: false; message: string; code?: string };

/** Connects and resolves once the handshake succeeds or fails. */
export function connect(socket: AppClientSocket): Promise<ConnectResult> {
  return new Promise((resolve) => {
    socket.once("connect", () => resolve({ ok: true }));
    socket.once("connect_error", (err: Error & { data?: { code?: string } }) =>
      resolve({ ok: false, message: err.message, code: err.data?.code }),
    );
    socket.connect();
  });
}

/** Connects a user and fails the test if the handshake is refused. */
export async function connectUser(server: TestServer, user: Pick<TestUser, "token">): Promise<AppClientSocket> {
  const socket = createClient(server.url, { token: user.token });
  const result = await connect(socket);
  if (!result.ok) throw new Error(`Connect failed: ${result.message}`);
  return socket;
}

export function waitFor<T>(register: (resolve: (value: T) => void) => void, timeoutMs = 5_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs}ms`)), timeoutMs);
    register((value) => {
      clearTimeout(timer);
      resolve(value);
    });
  });
}

/** Resolves with the next occurrence of a server → client event (optionally matching a predicate). */
export function nextEvent<E extends keyof ServerToClientEvents>(
  socket: AppClientSocket,
  event: E,
  predicate: (payload: Parameters<ServerToClientEvents[E]>[0]) => boolean = () => true,
  timeoutMs = 5_000,
): Promise<Parameters<ServerToClientEvents[E]>[0]> {
  return new Promise((resolve, reject) => {
    const handler = (payload: Parameters<ServerToClientEvents[E]>[0]) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      (socket.off as (e: string, h: unknown) => void)(event, handler);
      resolve(payload);
    };
    const timer = setTimeout(() => {
      (socket.off as (e: string, h: unknown) => void)(event, handler);
      reject(new Error(`No "${String(event)}" within ${timeoutMs}ms`));
    }, timeoutMs);
    (socket.on as (e: string, h: unknown) => void)(event, handler);
  });
}

/** Asserts that an event does NOT arrive within the window. */
export async function expectNoEvent(socket: AppClientSocket, event: keyof ServerToClientEvents, windowMs = 300): Promise<void> {
  let received = false;
  const handler = () => (received = true);
  (socket.on as (e: string, h: unknown) => void)(event, handler);
  await new Promise((r) => setTimeout(r, windowMs));
  (socket.off as (e: string, h: unknown) => void)(event, handler);
  if (received) throw new Error(`Unexpected "${String(event)}" event`);
}

/** Emits and unwraps a successful acknowledgement, throwing on errors. */
export async function call<E extends ClientEventName>(socket: AppClientSocket, event: E, payload: ClientEventPayload<E>) {
  const res = await emitWithAck(socket, event, payload, 8_000);
  if (!res.ok) throw new Error(`${event} failed: ${res.error.code} ${res.error.message}`);
  return res.data;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

export interface RouteCall {
  method?: string;
  path?: string;
  body?: unknown;
  token?: string;
  params?: Record<string, string>;
  origin?: string | null;
  headers?: Record<string, string>;
  /** Client IP seen by rate limiting; a fresh one per call unless given. */
  ip?: string;
}

/** Invokes a Route Handler directly with a realistic request. */
export async function callRoute(handler: unknown, options: RouteCall = {}) {
  const method = options.method ?? "GET";
  const headers = new Headers(options.headers);
  headers.set("x-cs-client-ip", options.ip ?? `198.51.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`);
  if (options.origin !== null) headers.set("origin", options.origin ?? TEST_ORIGIN);
  if (options.token) headers.set("cookie", `${COOKIE_NAME}=${options.token}`);
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const req = new NextRequest(new URL(options.path ?? "/api/test", TEST_ORIGIN), {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const res = await (handler as Handler)(req, { params: Promise.resolve(options.params ?? {}) });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  // Tests navigate arbitrary JSON response shapes.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, json: json as Record<string, any>, headers: res.headers };
}
