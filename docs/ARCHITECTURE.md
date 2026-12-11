# ConnectSphere Architecture

This document describes how ConnectSphere is built and why. It is updated at the end of every phase.
Architecture decisions are recorded in [DECISIONS.md](./DECISIONS.md).

## 1. System overview

```
                 ┌──────────────────────── Load balancer / reverse proxy ────────────────────────┐
 Browser ──TLS──▶│  HTTP + WebSocket upgrade, health checks on /readyz, sticky sessions (polling)│
                 └───────────────┬───────────────────────────────┬───────────────────────────────┘
                                 │                               │
                   ┌─────────────▼─────────────┐   ┌─────────────▼─────────────┐
                   │ ConnectSphere instance A  │   │ ConnectSphere instance B  │   … N
                   │  one Node.js process:     │   │                           │
                   │  ┌─────────────────────┐  │   │                           │
                   │  │ node:http server    │  │   │                           │
                   │  │  ├ /healthz /readyz │  │   │                           │
                   │  │  ├ /socket.io/* ────┼──┼─▶ Socket.IO (auth, rooms, handlers)
                   │  │  └ everything else ─┼──┼─▶ Next.js (pages, REST route handlers)
                   │  └─────────────────────┘  │   │                           │
                   └──────┬──────────────┬─────┘   └──────┬──────────────┬─────┘
                          │              │                │              │
                ┌─────────▼───┐   ┌──────▼───────────────▼──┐   ┌───────▼────────┐
                │  MongoDB    │   │  Redis                   │   │ Object storage │
                │ source of   │   │  Socket.IO adapter pub/sub│   │ (R2/S3, Phase 6)│
                │ truth       │   │  rate limits, presence    │   └────────────────┘
                └─────────────┘   └──────────────────────────┘
```

- **One deployable, one process per instance.** Next.js and Socket.IO share a single HTTP server
  started by [`server.ts`](../server.ts) → [`src/server/app-server.ts`](../src/server/app-server.ts).
  No microservices.
- **Persistent hosting only.** Socket.IO keeps long-lived connections, so instances run as
  containers or VMs, never as short-lived serverless functions.
- **MongoDB is the source of truth.** Redis carries transient, rebuildable state: pub/sub fan-out,
  rate-limit counters, and later presence and typing. Losing Redis loses no messages.

## 2. Process start-up and request routing

1. `server.ts` loads `.env*` files with `@next/env` (same rules as `next dev`/`next start`).
2. [`getEnv()`](../src/server/config/env.ts) validates every variable with Zod. An invalid
   configuration stops the process with a list of every problem.
3. MongoDB and Redis connect. Failure to connect is fatal: the process exits non-zero so the
   orchestrator restarts it instead of serving traffic it can't handle.
4. The HTTP server is created with our request listener **before** Socket.IO attaches. Engine.IO
   wraps existing listeners and takes only `/socket.io/` traffic, so Next never sees socket requests.
5. Next.js is created with `httpServer` so its dev HMR WebSocket upgrades share the server. Next
   ignores upgrade paths it doesn't own, and Socket.IO is configured with `destroyUpgrade: false`
   so it leaves Next's upgrades alone. Verified in dev: HMR upgrade returns 101.
6. Request listener order: health endpoints → body-size guard (413) → security headers (Helmet)
   → Next.js.

### Shared singletons across bundles

`server.ts` runs under Node/tsx, while route handlers are bundled by Turbopack, so each gets its
own copy of every module. Shared resources (Mongo connection state, Redis clients, logger, env,
Socket.IO server) live on `globalThis` under `Symbol.for("connectsphere.*")` keys
([`global-singleton.ts`](../src/lib/global-singleton.ts)). A REST handler can therefore reach the
running Socket.IO server through [`getSocketServer()`](../src/server/socket/socket-registry.ts).

## 3. Source layout

```
server.ts                     entry point (env loading → app-server)
src/
  app/                        Next.js App Router (pages, route handlers)
  components/                 UI (ui/ = shadcn primitives, layout/, brand/, system/, chat/ …)
  hooks/ stores/              React hooks, Zustand stores
  types/socket.ts             THE event contract shared by server and browser
  lib/                        code usable by more than one side
    socket/                   browser socket: client, provider, reconnect, ack helper
    auth/                     session token + cookie primitives
    database/ redis/          connection management, rate limiter
  server/                     server-only code (never imported by client components)
    config/                   env validation, constants
    http/                     health, origin policy, security headers
    socket/                   Socket.IO server, auth, rooms, guard, handlers/
    models/ repositories/     Mongoose schemas and data access
    services/                 business logic (sessions now; messaging etc. later)
    shutdown.ts               graceful shutdown
tests/unit | integration | e2e
```

Rules: client code never imports from `src/server`. Handlers call services; services call
repositories; only repositories touch Mongoose models.

## 4. Authentication model

- Sessions are **opaque random tokens** (256-bit) in an HTTP-only cookie (`cs_session`, or
  `__Secure-cs_session` on HTTPS). The database stores only `HMAC-SHA256(token, SESSION_SECRET)`.
- A session is valid while `revokedAt == null && expiresAt > now`. A TTL index deletes expired
  sessions.
- Phase 1 provides the session store, resolution and revocation. Registration and login, which
  create sessions, arrive in Phase 2.

## 5. Real-time layer

### Handshake

[`socket-auth.ts`](../src/server/socket/socket-auth.ts) runs on every connection:

1. **Origin check** (`allowRequest`): browsers don't apply CORS to WebSockets, so the server
   rejects any request whose `Origin` isn't allowlisted. This blocks cross-site WebSocket
   hijacking. A request without an `Origin` header is allowed but still needs a valid cookie.
2. **Session check**: the token is read only from the session cookie. Values in
   `handshake.auth` or the query string are ignored, so a client can't claim an identity.
3. `socket.data = { userId, sessionId, sessionExpiresAt }` becomes the only trusted identity.
4. A timer disconnects the socket (`session_expired: expired`) when the session expires.

A rejected handshake reaches the client as `connect_error` with `data.code` set to
`UNAUTHORIZED`, `FORBIDDEN` or `INTERNAL_ERROR`.

### Rooms

Clients can't join rooms; there is no event for it, and unknown events are rejected. The server
assigns rooms ([`socket-rooms.ts`](../src/server/socket/socket-rooms.ts)):

| Room | Members | Used for |
|------|---------|----------|
| `user:<id>` | every tab/device of a user | per-user events, multi-device fan-out |
| `session:<id>` | every tab of one login | instant revocation (`disconnectSessionSockets`) |
| `conversation:<id>` | joined after a MongoDB membership check (Phase 3) | conversation events |

### Event pipeline

```
client emit ─▶ event guard ─────────────▶ handler wrapper ───────────▶ handler ─▶ ack envelope
               • allowlist (CLIENT_EVENTS)  • Zod validation            • userId from socket.data
               • per-user rate limit        • error → code mapping      • services / repositories
```

- **Contract** ([`src/types/socket.ts`](../src/types/socket.ts)): `ClientEventMap` maps each event to
  `{ payload, response }`, which drives both the typed server and client. A compile-time check
  keeps the runtime allowlist complete.
- **Acknowledgement envelope**: every client event is acknowledged with
  `{ ok: true, data } | { ok: false, error: { code, message, fieldErrors?, retryAfterMs? } }`.
  The client helper [`emitWithAck`](../src/lib/socket/socket-ack.ts) never throws. A missing ack
  becomes `TIMEOUT`.
- **Rate limit**: a fixed window per *user* (not per socket, so extra tabs don't raise the
  budget), counted atomically in Redis by a Lua script and shared by all instances. If the limiter
  is unavailable, events are refused.

### Client connection management

- One socket per tab ([`getBrowserSocket`](../src/lib/socket/socket-client.ts)), owned by
  `SocketProvider` and read with `useSocket()`. Components never call `io()`.
- Transports: WebSocket first, then long-polling if WebSockets are blocked (`tryAllTransports`).
- [`socket-reconnect.ts`](../src/lib/socket/socket-reconnect.ts) tracks state in a Zustand store
  (`connecting / connected / reconnecting / offline / unauthorized / session_expired`). It retries
  cases Socket.IO won't retry on its own: server-initiated disconnects and transient middleware
  errors. It reconnects on `online` and when the tab becomes visible, and stops on auth failures.
- `onConnected({ isReconnect })` is where later phases resync missed messages, unread counts and
  pending sends from MongoDB. Socket.IO connection-state recovery is deliberately not relied on.

## 6. Scaling

- **Socket.IO Redis adapter** (`@socket.io/redis-adapter`, key prefix `cs:socket.io`): emits to a
  room reach sockets on every instance, and `fetchSockets()` / `disconnectSockets()` work
  cluster-wide. Clients are pinned to RESP2 because adapter 8.x parses RESP2 replies and ioredis 6
  defaults to RESP3.
- **Sticky sessions**: WebSocket connections are naturally pinned. HTTP long-polling sends several
  requests per session, and all of them must reach the same instance, so the load balancer needs
  sticky sessions (cookie or IP hash) whenever polling is enabled across multiple instances. The
  alternative is WebSocket-only transport, which needs no stickiness but leaves clients behind
  WebSocket-blocking proxies unable to connect. The default keeps the polling fallback.
- **Health**: `/healthz` is liveness (process alive). `/readyz` is readiness: it pings MongoDB and
  Redis with a 2s timeout and returns 503 while draining.

## 7. Graceful shutdown

On SIGTERM or SIGINT ([`shutdown.ts`](../src/server/shutdown.ts)):

1. `/readyz` returns `draining` (503), and new HTTP responses carry `Connection: close`.
2. The server waits `SHUTDOWN_DRAIN_DELAY_MS` for the load balancer to notice.
3. `io.close()` closes sockets at the transport level, so clients auto-reconnect to another
   instance. It also closes the HTTP server, and idle keep-alive sockets are closed.
4. Next.js, MongoDB and Redis close in that order.
5. If any step exceeds `SHUTDOWN_TIMEOUT_MS`, the process force-exits with code 1.

The Docker image runs `node` as PID 1 directly (no shell), so signals reach it.

## 8. Security baseline (Phase 1)

| Area | Control |
|------|---------|
| Config | Zod-validated env, ≥32-char secret, placeholder secret rejected in production |
| Sessions | opaque tokens, HMAC at rest, HTTP-only cookie, `__Secure-` prefix on HTTPS, TTL expiry, instant revocation |
| Sockets | origin allowlist, cookie-only auth, server-owned rooms, event allowlist, Zod validation, per-user rate limit, 100 KB packet cap |
| HTTP | Helmet (CSP, frame-ancestors none, nosniff, referrer policy, HSTS on HTTPS), `x-powered-by` off, 1 MB body cap (413) |
| Logging | pino with redaction of cookies, auth headers, passwords and tokens |

Known gaps, each owned by a later phase: CSP allows `'unsafe-inline'` scripts until per-request
nonces land (Phase 9); CSRF protection for REST mutations and login brute-force limits come with
the auth endpoints (Phase 2). ConnectSphere does **not** offer end-to-end encryption. TLS protects
data in transit only.

## 9. Testing strategy

| Layer | Tooling | Runs against |
|-------|---------|--------------|
| Unit | Vitest | pure modules (env, tokens, limiter, health, origin policy) |
| Integration | Vitest + real Socket.IO server + `socket.io-client` | in-memory MongoDB **replica set** (`mongodb-memory-server`); Redis tests need `TEST_REDIS_URL` |
| End-to-end | Playwright (desktop + mobile Chromium) | a running production build |

Start Vitest through `npm test` (or `scripts/vitest.mjs`). On Windows, a lower-case drive letter
in the working directory otherwise makes Vitest load its runner twice.
