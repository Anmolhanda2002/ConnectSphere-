# Architecture Decision Records

Short records of decisions that shape the codebase. Add new entries at the bottom and never
rewrite accepted ones: supersede them with a new entry.

---

## ADR-001 — Custom Node.js server hosting Next.js and Socket.IO

**Status:** accepted (Phase 1)

**Context.** Socket.IO needs a long-lived Node.js process holding WebSocket connections. Next.js
route handlers and serverless platforms can't do that.

**Decision.** One process per instance runs a `node:http` server that hosts both Next.js (via
`next({ httpServer })`) and Socket.IO. Production builds bundle `server.ts` with esbuild to
`dist/server.cjs`.

**Consequences.** The app must run on persistent infrastructure (containers or VMs).
`output: "standalone"` can't be used, because it emits its own server and doesn't trace custom
server files, so the Docker image ships `.next/` plus production `node_modules`.

## ADR-002 — Opaque, revocable session tokens instead of JWTs

**Status:** accepted (Phase 1)

**Decision.** A 256-bit random token in an HTTP-only cookie. MongoDB stores only an HMAC of it.

**Why.** Logout, "sign out other devices" and account deactivation must take effect immediately,
including on open sockets. Revocation joins the `session:<id>` room and disconnects it
cluster-wide. Stateless JWTs can't be revoked without a deny-list, which brings back the same
lookup. Hashing means a database leak doesn't hand out usable sessions.

**Trade-off.** One indexed lookup per handshake and per authenticated request. A Redis cache can
be added in Phase 9 if profiling shows a need.

## ADR-003 — Identity comes only from the handshake cookie

**Status:** accepted (Phase 1)

**Decision.** The socket middleware ignores `handshake.auth` and query parameters. Handlers read
the acting user only from `socket.data.userId`. Event payloads never carry the actor's ID.

## ADR-004 — Server-owned room membership and an event allowlist

**Status:** accepted (Phase 1)

**Decision.** No client event joins rooms. The server joins sockets to rooms after checking
authorization in MongoDB. Events not listed in `CLIENT_EVENTS` are rejected before reaching any
handler, and a compile-time check keeps the list in sync with the typed contract.

## ADR-005 — Uniform acknowledgement envelope

**Status:** accepted (Phase 1)

**Decision.** Every client → server event takes `(payload, ack)`, and the ack always receives
`{ ok: true, data } | { ok: false, error: { code, message, … } }`. The client wrapper converts a
missing ack into `TIMEOUT` instead of throwing.

**Why.** One code path handles success, validation errors, authorization errors, rate limiting and
timeouts. Message sending (Phase 3) builds its retry and idempotency logic on top of this.

## ADR-006 — MongoDB as the source of truth; no reliance on Socket.IO recovery

**Status:** accepted (Phase 1)

**Decision.** Socket.IO `connectionStateRecovery` is not enabled. It isn't supported by the Redis
pub/sub adapter and only covers short disconnects. After every (re)connection the client resyncs
from MongoDB through the `onConnected` hook.

## ADR-007 — Redis pub/sub adapter, pinned to RESP2

**Status:** accepted (Phase 1)

**Decision.** Use `@socket.io/redis-adapter` with dedicated pub and sub connections, and pin
ioredis to `protocol: 2`.

**Why.** ioredis 6 defaults to RESP3, while adapter 8.x parses RESP2 reply shapes
(e.g. `PUBSUB NUMSUB`). Revisit when the adapter declares RESP3 support. The Redis Streams adapter
was not chosen: it offers recovery we don't rely on (ADR-006) and makes Redis memory usage
grow with traffic.

## ADR-008 — WebSocket-first transport with polling fallback

**Status:** accepted (Phase 1)

**Decision.** The client tries WebSocket first and falls back to long-polling
(`tryAllTransports: true`).

**Consequences.** Multi-instance deployments need sticky sessions at the load balancer for
polling clients. Deployments that can guarantee WebSocket support may switch to WebSocket-only and
drop stickiness, at the cost of clients behind WebSocket-blocking proxies.

## ADR-009 — Single-node MongoDB replica set in development

**Status:** accepted (Phase 1)

**Decision.** Docker Compose and the integration tests run MongoDB as a one-member replica set,
and URIs use `directConnection=true`.

**Why.** Group membership changes and message-plus-conversation updates need multi-document
transactions, which require a replica set. The same URI works from the host and from containers.

## ADR-010 — Design tokens as CSS variables (Tailwind v4 + shadcn/ui)

**Status:** accepted (Phase 1)

**Decision.** All colors, radii and shadows are CSS custom properties in `globals.css` in three
layers: brand palette → semantic (shadcn names) → product roles (`--bubble-*`, `--presence-*`,
`--receipt-read`, …). Components use only the generated utilities. Dark mode is `.dark` on
`<html>`, and accent presets use `data-accent`. A blocking inline script applies the saved theme
before first paint.

**Consequences.** Theme customization in Settings changes attributes, not component code.
shadcn's `accent` is a subtle hover surface, so the brand cyan accent is exposed as `highlight`.
