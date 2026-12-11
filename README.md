<div align="center">

<img src="docs/assets/banner.svg" alt="ConnectSphere — real-time chat, groups and voice & video calls" width="100%">

<br>

**A full-stack, real-time chat and calling platform: private chats, groups, voice notes, media and WebRTC calls, built on one Next.js + Socket.IO server.**

<br>

![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4-010101?logo=socketdotio&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-8-47A248?logo=mongodb&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-8-DC382D?logo=redis&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)
![WebRTC](https://img.shields.io/badge/WebRTC-calls-333333?logo=webrtc&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.12-5FA04E?logo=nodedotjs&logoColor=white)

[Features](#-features) ·
[Screenshots](#-screenshots) ·
[Architecture](#-architecture) ·
[Quick start](#-quick-start) ·
[Environment](#-environment-variables) ·
[Deployment](#-deployment) ·
[API](#-api-reference)

</div>

---

## 🎬 Demo

<div align="center">
<img src="docs/assets/demo.gif" alt="ConnectSphere demo: landing page, sign up, sign in, live chat with typing indicator, group chat, dark mode, settings and contacts" width="90%">
<br>
<sub>Landing page → sign up → sign in → live chat (typing indicator, then the message arrives in real time) → group chat → dark mode → settings → contacts</sub>
</div>

---

## 📑 Table of contents

- [About](#-about)
- [Features](#-features)
- [Screenshots](#-screenshots)
- [Tech stack](#-tech-stack)
- [Architecture](#-architecture)
- [Project structure](#-project-structure)
- [Quick start](#-quick-start)
- [Environment variables](#-environment-variables)
- [Scripts](#-scripts)
- [API reference](#-api-reference)
- [Real-time events](#-real-time-events)
- [Testing](#-testing)
- [Deployment](#-deployment)
- [Security](#-security)
- [Roadmap](#-roadmap)
- [Troubleshooting](#-troubleshooting)
- [Documentation](#-documentation)

---

## 💡 About

**ConnectSphere** is a modern messaging app for the web, in the style of WhatsApp or Telegram. People can sign up,
add contacts, chat one-to-one or in groups, send photos, files and voice notes, react to and reply to messages, and
start voice or video calls, all updating live in every open tab and device.

It runs as **one deployable Node.js process**: a custom HTTP server hosts both **Next.js** (pages and REST API) and a
**Socket.IO** gateway (real-time events). **MongoDB** is the source of truth for every message. **Redis** carries
short-lived state such as presence, typing, rate limits and pub/sub, so several server instances can run behind a load
balancer and still deliver every message.

---

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

### 🔐 Accounts & security
- Register, sign in with e-mail **or** username
- E-mail verification and password reset links
- Argon2 password hashing
- Opaque, revocable session cookies (HMAC-hashed at rest)
- **Active sessions list**: see every device and sign it out remotely
- Change password, deactivate account
- Audit log of security events

</td>
<td width="50%" valign="top">

### 💬 Messaging
- One-to-one and group conversations
- Live delivery through Socket.IO with **idempotent sends** (a retry never duplicates)
- **Sent / delivered / read** ticks and per-message receipts
- Typing and recording indicators
- Online status and last seen, with privacy controls
- Reply, forward, edit (time-limited), delete for me / for everyone
- Emoji reactions, pinned and starred messages
- Full-text search across chats, people and messages
- Unread counters, mute, "Unread messages" divider

</td>
</tr>
<tr>
<td valign="top">

### 👥 Groups
- Create groups with a name, description and photo
- Roles and permissions (owner, admins, members)
- Add or remove members, promote, transfer ownership
- Shareable **invite links**
- Announcement mode (only admins post)
- System messages for member changes

</td>
<td valign="top">

### 📎 Media & voice
- Photos, videos, documents and **voice notes**
- Direct-to-bucket uploads with **pre-signed URLs** (Cloudflare R2 / S3) or local disk
- File-type sniffing, size limits, optional **ClamAV** scanning
- Image processing with `sharp`
- Per-conversation media gallery

</td>
</tr>
<tr>
<td valign="top">

### 📞 Voice & video calls
- One-to-one **WebRTC** audio and video calls
- Signaling over Socket.IO (offer / answer / ICE)
- STUN + TURN relay support
- Mute and camera toggles, busy / rejected / answered elsewhere states
- Call history

</td>
<td valign="top">

### 🎨 Experience
- Responsive layout for desktop and mobile
- Light, dark and system themes, plus 5 accent colours
- Notification centre and notification settings
- Contacts, blocking and reporting
- Accessible components (Radix / shadcn/ui), smooth Motion animations
- Virtualised message list for long histories

</td>
</tr>
</table>

---

## 📸 Screenshots

<table>
<tr>
<td width="50%"><img src="docs/assets/screenshots/landing.png" alt="Landing page"><p align="center"><b>Landing page</b></p></td>
<td width="50%"><img src="docs/assets/screenshots/chat-live.png" alt="Private chat in light mode"><p align="center"><b>Private chat with read receipts and reactions</b></p></td>
</tr>
<tr>
<td><img src="docs/assets/screenshots/chat-typing.png" alt="Typing indicator"><p align="center"><b>Live typing indicator</b></p></td>
<td><img src="docs/assets/screenshots/group.png" alt="Group chat"><p align="center"><b>Group chat with system messages</b></p></td>
</tr>
<tr>
<td><img src="docs/assets/screenshots/chat-dark.png" alt="Dark mode"><p align="center"><b>Dark mode</b></p></td>
<td><img src="docs/assets/screenshots/settings.png" alt="Profile settings"><p align="center"><b>Profile settings</b></p></td>
</tr>
<tr>
<td><img src="docs/assets/screenshots/register.png" alt="Create account"><p align="center"><b>Create an account</b></p></td>
<td><img src="docs/assets/screenshots/login.png" alt="Sign in"><p align="center"><b>Sign in</b></p></td>
</tr>
</table>

<div align="center">
<img src="docs/assets/screenshots/mobile-list.png" alt="Mobile chat list" width="260">
&nbsp;&nbsp;&nbsp;
<img src="docs/assets/screenshots/mobile-chat.png" alt="Mobile chat" width="260">
<br><sub><b>Mobile layout</b></sub>
</div>

---

## 🧰 Tech stack

| Layer | Technology |
|-------|------------|
| **App** | Next.js 16 (App Router, Turbopack), React 19, TypeScript (strict) |
| **UI** | Tailwind CSS v4, shadcn/ui (Radix), Lucide icons, Motion, Sonner toasts, react-virtuoso |
| **State & forms** | Zustand, TanStack Query, React Hook Form + Zod |
| **Real-time** | Socket.IO 4 on a custom Node.js server, `@socket.io/redis-adapter` for multiple instances |
| **Database** | MongoDB 8 with Mongoose 9 (single-node replica set for transactions) |
| **Cache / pub-sub** | Redis 8 with ioredis 6 (presence, typing, rate limits, socket fan-out) |
| **Auth** | Opaque session tokens, `@node-rs/argon2`, HTTP-only cookies |
| **Storage** | Cloudflare R2 / AWS S3 (`@aws-sdk/client-s3`, pre-signed URLs) or local disk, `sharp`, `file-type` |
| **E-mail** | Nodemailer (SMTP) |
| **Calls** | WebRTC with STUN/TURN |
| **Logging** | pino (+ pino-pretty in development) |
| **Testing** | Vitest (unit + integration with in-memory MongoDB), Playwright end-to-end |
| **Ops** | Docker (multi-stage, non-root), Docker Compose, health and readiness probes, graceful shutdown |

---

## 🏗 Architecture

<div align="center">
<img src="docs/assets/message-flow.svg" alt="Animated diagram: a message goes from the sender to server instance A, is saved in MongoDB, acknowledged, published through Redis and delivered by instance B to the receiver" width="100%">
</div>

```mermaid
flowchart LR
    subgraph Clients
        A[Browser / PWA<br/>React 19 UI]
    end

    subgraph LB[Load balancer / reverse proxy]
        P[TLS · WebSocket upgrade<br/>health checks on /readyz]
    end

    subgraph Node[ConnectSphere instance  ×N]
        H[node:http server]
        H -->|/healthz /readyz| HC[Health]
        H -->|/socket.io/*| S[Socket.IO gateway<br/>auth · rooms · rate limit]
        H -->|everything else| N[Next.js<br/>pages + REST API]
        S --> SV[Services]
        N --> SV
        SV --> R[Repositories]
    end

    A <-->|HTTPS + WebSocket| P --> H
    R --> M[(MongoDB<br/>source of truth)]
    S <--> RD[(Redis<br/>pub/sub · presence · limits)]
    SV --> O[(R2 / S3<br/>media)]
    SV --> E[SMTP]
    A <-.->|WebRTC media| A
```

**Key design decisions** (full list in [docs/DECISIONS.md](docs/DECISIONS.md)):

| # | Decision | Why |
|---|----------|-----|
| 1 | One custom Node server runs Next.js **and** Socket.IO | One deployable, shared sessions, no microservices |
| 2 | Opaque, revocable session tokens instead of JWTs | Instant sign-out of any device |
| 3 | Identity comes only from the handshake cookie | Clients can't claim another user's identity |
| 4 | Server-owned rooms and an event allowlist | Clients can't join rooms they don't belong to |
| 5 | Uniform `{ ok, data } / { ok, error }` acknowledgements | Predictable error handling on the client |
| 6 | MongoDB is the source of truth; resync on reconnect | No messages lost if Redis or a socket drops |
| 7 | Redis pub/sub adapter (RESP2) | Events reach users on any instance |
| 8 | WebSocket first, long-polling fallback | Works behind restrictive proxies |

**Request flow:** health endpoints → body-size guard (413) → security headers (Helmet) → Next.js.
**Socket flow:** origin check → session cookie check → event allowlist → per-user rate limit → Zod validation → handler → service → repository.

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 📁 Project structure

```
connectsphere/
├── server.ts                    Entry point: loads .env, starts the app server
├── src/
│   ├── app/                     Next.js App Router
│   │   ├── (auth)/              login, register, verify-email, forgot/reset password
│   │   ├── (main)/              chat, contacts, groups, calls, settings
│   │   └── api/                 REST route handlers (auth, conversations, messages, uploads…)
│   ├── components/              UI: chat, messages, conversations, calls, groups, settings, ui/ (shadcn)
│   ├── hooks/                   React hooks
│   ├── stores/                  Zustand stores
│   ├── types/socket.ts          The typed event contract shared by server and browser
│   ├── lib/                     Shared client/server code: socket client, auth, validators, storage policy
│   └── server/                  Server-only code
│       ├── config/              Zod-validated environment
│       ├── http/                Health, origin policy, security headers, API wrapper
│       ├── socket/              Socket.IO server, auth, rooms, guard, handlers
│       ├── models/              Mongoose schemas (user, session, conversation, message, group, call…)
│       ├── repositories/        Data access
│       ├── services/            Business logic (auth, messages, groups, calls, uploads, search…)
│       ├── storage/             Local disk and S3/R2 drivers
│       ├── dev/                 Embedded MongoDB + in-process Redis for `dev:memory`
│       └── shutdown.ts          Graceful shutdown
├── tests/
│   ├── unit/                    Pure modules
│   ├── integration/             Real Socket.IO server + in-memory MongoDB replica set
│   └── e2e/                     Playwright (two and three real users)
├── scripts/                     Server bundler, Vitest launcher, dev:memory launcher
├── docs/                        Architecture, decisions, README assets
├── Dockerfile                   Multi-stage production image
└── docker-compose.yml           MongoDB + Redis (+ the app with --profile app)
```

**Layering rule:** client code never imports from `src/server`. Handlers call services, services call repositories,
and only repositories touch Mongoose models.

---

## 🚀 Quick start

### Prerequisites

- **Node.js ≥ 22.12**
- One of: **Docker** (recommended), a local MongoDB + Redis, or nothing at all (the in-memory option)

### Option 1 · Zero setup (no MongoDB or Redis needed)

```bash
git clone <your-repo-url> connectsphere
cd connectsphere
npm install
cp .env.example .env          # then set SESSION_SECRET (see below)
npm run dev:memory            # http://localhost:3000
```

`dev:memory` starts an embedded MongoDB replica set (data kept in `.data/mongo`) and an in-process Redis double.
It is for development only and refuses to run with `NODE_ENV=production`.

### Option 2 · Docker for MongoDB and Redis (recommended)

```bash
npm install
cp .env.example .env          # set SESSION_SECRET
docker compose up -d          # MongoDB (single-node replica set) + Redis
npm run dev                   # http://localhost:3000
```

Check readiness at `http://localhost:3000/readyz` and liveness at `/healthz`.

### Option 3 · Everything in containers (production build)

```bash
SESSION_SECRET=$(openssl rand -base64 48) docker compose --profile app up --build
```

### Generate a session secret

```bash
openssl rand -base64 48
# or, without OpenSSL:
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

<details>
<summary><b>Using a MongoDB installed as a Windows or macOS service (no Docker)</b></summary>

A MongoDB installed as a service runs as a **standalone** server, which has no transactions. The app still works
(multi-step writes run one by one and the server logs a warning at startup), but those writes are no longer
all-or-nothing. To enable transactions, turn it into a single-node replica set once:

1. Open `mongod.cfg` as administrator (Windows: `C:\Program Files\MongoDB\Server\<version>\bin\mongod.cfg`) and add:
   ```yaml
   replication:
     replSetName: rs0
   ```
2. Restart the service (Windows, admin terminal: `net stop MongoDB` then `net start MongoDB`).
3. Initiate the replica set once:
   `mongosh --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'127.0.0.1:27017'}]})"`
4. Add `?replicaSet=rs0` to `MONGODB_URI`, e.g. `mongodb://127.0.0.1:27017/connectsphere?replicaSet=rs0`,
   and restart the app. The startup log then says `MongoDB connected` with no warning.

</details>

---

## 🔧 Environment variables

All variables live in [`.env.example`](.env.example) and are validated with Zod at start-up by
[`src/server/config/env.ts`](src/server/config/env.ts). **If any value is invalid, the server refuses to start and
lists every problem.** `NEXT_PUBLIC_*` values are inlined into the browser bundle at build time, so changing them needs
a rebuild (pass them as Docker build args).

Copy the template and edit it:

```bash
cp .env.example .env
```

### Complete `.env.example`

```env
# --- Runtime ----------------------------------------------------------------
NODE_ENV=development                 # development | test | production
HOST=0.0.0.0
PORT=3000
INSTANCE_ID=                         # optional log/health label, default <hostname>-<pid>

# --- Public URLs (inlined into the browser bundle at build time) ------------
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_SOCKET_URL=              # empty = same origin as the app (recommended)

# --- Data stores ------------------------------------------------------------
MONGODB_URI=mongodb://localhost:27017/connectsphere?directConnection=true   # or "memory" in development
REDIS_URL=redis://localhost:6379                                           # or "memory" in development

# --- Sessions & security ----------------------------------------------------
SESSION_SECRET=change-me-to-a-long-random-value-before-running   # ≥ 32 chars: openssl rand -base64 48
SESSION_TTL_DAYS=30
COOKIE_DOMAIN=                       # only to share the cookie across subdomains
CORS_ORIGINS=                        # extra allowed origins, comma-separated
TRUST_PROXY=false                    # true behind a proxy that sets X-Forwarded-For
MAX_HTTP_BODY_BYTES=1048576
SOCKET_RATE_LIMIT_POINTS=120         # socket events per user…
SOCKET_RATE_LIMIT_WINDOW_MS=10000    # …per this window

# --- Accounts & messaging rules ---------------------------------------------
REQUIRE_EMAIL_VERIFICATION=false
MESSAGE_EDIT_WINDOW_MINUTES=15       # 0 = no limit
MESSAGE_DELETE_WINDOW_HOURS=48       # 0 = no limit
MAX_GROUP_MEMBERS=512

# --- Logging ----------------------------------------------------------------
LOG_LEVEL=info                       # fatal | error | warn | info | debug | trace | silent
LOG_PRETTY=true

# --- Graceful shutdown ------------------------------------------------------
SHUTDOWN_DRAIN_DELAY_MS=0
SHUTDOWN_TIMEOUT_MS=25000

# --- File storage -----------------------------------------------------------
STORAGE_DRIVER=local                 # local | s3
LOCAL_STORAGE_DIR=.data/uploads
MAX_UPLOAD_BYTES=104857600           # 100 MB
CLAMAV_HOST=                         # optional malware scanning
CLAMAV_PORT=3310

# --- Cloudflare R2 / S3-compatible (STORAGE_DRIVER=s3) ----------------------
R2_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=
R2_PUBLIC_URL=
S3_ENDPOINT=                         # AWS S3 / MinIO; overrides the R2 endpoint
S3_REGION=auto

# --- E-mail -----------------------------------------------------------------
SMTP_HOST=                           # empty = e-mails are written to the log
SMTP_PORT=
SMTP_USER=
SMTP_PASSWORD=
SMTP_SECURE=false
MAIL_FROM=ConnectSphere <no-reply@connectsphere.local>

# --- WebRTC calls -----------------------------------------------------------
STUN_URLS=stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302
TURN_URL=
TURN_USERNAME=
TURN_CREDENTIAL=
```

### Variable reference

<details open>
<summary><b>Runtime, URLs and data stores</b></summary>

| Variable | Required | Default | Description |
|----------|:-------:|---------|-------------|
| `NODE_ENV` | | `development` | `development`, `test` or `production` |
| `HOST` | | `0.0.0.0` | Interface the HTTP server binds to |
| `PORT` | | `3000` | HTTP port |
| `INSTANCE_ID` | | `<hostname>-<pid>` | Label shown in logs and health responses |
| `NEXT_PUBLIC_APP_URL` | ✅ | | Public URL of the app. Drives CORS, secure cookies and HSTS (`https://` turns them on) |
| `NEXT_PUBLIC_SOCKET_URL` | | same origin | Separate Socket.IO origin, only if you host it elsewhere |
| `MONGODB_URI` | ✅ | | MongoDB connection string. Use a replica set for transactions. `memory` = embedded (dev only) |
| `REDIS_URL` | ✅ | | Redis connection string. `memory` = in-process double (dev only) |

</details>

<details>
<summary><b>Sessions, security and rate limits</b></summary>

| Variable | Required | Default | Description |
|----------|:-------:|---------|-------------|
| `SESSION_SECRET` | ✅ | | ≥ 32 characters. Used to HMAC session tokens. The placeholder value is rejected in production |
| `SESSION_TTL_DAYS` | | `30` | Session lifetime (1–365) |
| `COOKIE_DOMAIN` | | | Share the session cookie across subdomains |
| `CORS_ORIGINS` | | | Extra allowed origins for CORS and Socket.IO, comma-separated |
| `TRUST_PROXY` | | `false` | Trust `X-Forwarded-For` from one reverse proxy |
| `MAX_HTTP_BODY_BYTES` | | `1048576` | Larger request bodies get `413` |
| `SOCKET_RATE_LIMIT_POINTS` | | `120` | Socket events allowed per user per window (shared by all tabs and instances) |
| `SOCKET_RATE_LIMIT_WINDOW_MS` | | `10000` | Rate-limit window length |

</details>

<details>
<summary><b>Accounts and messaging rules</b></summary>

| Variable | Default | Description |
|----------|---------|-------------|
| `REQUIRE_EMAIL_VERIFICATION` | `false` | Block sign-in until the e-mail address is verified |
| `MESSAGE_EDIT_WINDOW_MINUTES` | `15` | How long after sending a message can be edited (`0` = forever) |
| `MESSAGE_DELETE_WINDOW_HOURS` | `48` | How long "Delete for everyone" is allowed (`0` = forever) |
| `MAX_GROUP_MEMBERS` | `512` | Largest group size (3–5000) |

</details>

<details>
<summary><b>Logging and shutdown</b></summary>

| Variable | Default | Description |
|----------|---------|-------------|
| `LOG_LEVEL` | `info` | pino log level |
| `LOG_PRETTY` | `false` | Human-readable logs (development) |
| `SHUTDOWN_DRAIN_DELAY_MS` | `0` | Keep serving after `/readyz` turns 503 so the load balancer notices |
| `SHUTDOWN_TIMEOUT_MS` | `25000` | Force-exit if shutdown takes longer |

</details>

<details>
<summary><b>File storage (local, Cloudflare R2, S3)</b></summary>

| Variable | Default | Description |
|----------|---------|-------------|
| `STORAGE_DRIVER` | `local` | `local` (disk) or `s3` (R2 / any S3-compatible bucket) |
| `LOCAL_STORAGE_DIR` | `.data/uploads` | Upload folder for the `local` driver |
| `MAX_UPLOAD_BYTES` | `104857600` | Largest upload (100 MB) |
| `CLAMAV_HOST` / `CLAMAV_PORT` | – / `3310` | Optional ClamAV daemon for malware scanning |
| `R2_ACCOUNT_ID` | | Cloudflare account ID (builds the R2 endpoint) |
| `R2_ACCESS_KEY_ID` | | **Required with `s3`** |
| `R2_SECRET_ACCESS_KEY` | | **Required with `s3`** |
| `R2_BUCKET_NAME` | | **Required with `s3`** |
| `R2_PUBLIC_URL` | | Public base URL of the bucket (CDN) |
| `S3_ENDPOINT` | | Any S3-compatible endpoint (AWS S3, MinIO). With `s3`, set this or `R2_ACCOUNT_ID` |
| `S3_REGION` | `auto` | Bucket region |

</details>

<details>
<summary><b>E-mail and WebRTC</b></summary>

| Variable | Default | Description |
|----------|---------|-------------|
| `SMTP_HOST` | | SMTP server. **Without it, e-mails are written to the server log** (handy in development) |
| `SMTP_PORT` | | SMTP port (587 STARTTLS, 465 TLS) |
| `SMTP_USER` / `SMTP_PASSWORD` | | SMTP credentials |
| `SMTP_SECURE` | `false` | `true` for implicit TLS (port 465) |
| `MAIL_FROM` | `ConnectSphere <no-reply@connectsphere.local>` | Sender address |
| `STUN_URLS` | Google STUN servers | Comma-separated STUN servers |
| `TURN_URL` / `TURN_USERNAME` / `TURN_CREDENTIAL` | | TURN relay. Needed for calls between users behind strict NATs or firewalls |

</details>

> ⚠️ **Never commit `.env` or `.env.local`.** Both are ignored by `.gitignore`; only `.env.example` belongs in git.

---

## 📜 Scripts

| Script | Purpose |
|--------|---------|
| `npm run dev` | Custom server + Next.js dev server with hot reload (`tsx watch`) |
| `npm run dev:memory` | Same, with embedded MongoDB and in-process Redis (no installs needed) |
| `npm run build` | `next build` + bundle the custom server to `dist/server.cjs` |
| `npm start` | Run the production build |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run format` | Prettier |
| `npm test` | Unit + integration tests |
| `npm run test:unit` · `npm run test:integration` | One Vitest project |
| `npm run test:watch` | Vitest in watch mode |
| `npm run test:e2e` | Playwright end-to-end tests (needs a build, MongoDB and Redis) |
| `npm run check` | typecheck + lint + tests |

---

## 🔌 API reference

All REST endpoints live under `src/app/api` and return JSON. State-changing requests need the session cookie and an
allowed `Origin` header (CSRF protection).

| Area | Endpoints |
|------|-----------|
| **Health** | `GET /healthz` (liveness) · `GET /readyz` (MongoDB + Redis reachable, 503 while draining) |
| **Auth** | `POST /api/auth/register` · `login` · `logout` · `verify-email` · `resend-verification` · `forgot-password` · `reset-password` · `change-password` |
| **Sessions** | `GET /api/auth/sessions` · `DELETE /api/auth/sessions` (sign out other devices) · `DELETE /api/auth/sessions/:sessionId` |
| **Me** | `GET/PATCH/DELETE /api/me` · `GET/PATCH /api/me/settings` · `POST /api/me/deactivate` |
| **Users** | `GET /api/users/search` · `GET /api/users/:userId` |
| **Contacts & blocks** | `GET/POST /api/contacts` · `DELETE /api/contacts/:userId` · `GET/POST /api/blocks` · `DELETE /api/blocks/:userId` |
| **Conversations** | `GET /api/conversations` · `GET/PATCH /api/conversations/:id` · `GET …/:id/messages` · `GET …/:id/media` · `GET …/:id/pinned` |
| **Messages** | `GET /api/messages/:id/reactions` · `GET /api/messages/:id/receipts` · `GET /api/messages/starred` |
| **Groups** | `GET /api/groups/invite/:code` (invite preview; joining happens over Socket.IO) |
| **Uploads** | `POST /api/uploads` · `DELETE /api/uploads/:id` · `POST /api/uploads/:id/complete` · `GET /api/attachments/:id` · `GET /api/avatars/:id` · `PUT/GET /api/storage/local` (local driver) |
| **Calls** | `GET /api/calls` (history) · `GET /api/calls/ice-servers` |
| **Other** | `GET /api/search` · `GET /api/notifications` · `POST /api/notifications/read` · `POST /api/reports` |

---

## ⚡ Real-time events

The Socket.IO contract is fully typed in [`src/types/socket.ts`](src/types/socket.ts) and shared by the server and the
browser. Every client event is answered with `{ ok: true, data }` or `{ ok: false, error: { code, message } }`, and
any event not on the allowlist is rejected.

| Group | Client → server | Server → client |
|-------|-----------------|-----------------|
| **Conversations** | `conversation_create` · `conversation_mute` | `conversation_created` · `conversation_updated` · `conversation_deleted` · `conversation_read` |
| **Messages** | `message_send` · `message_edit` · `message_delete` · `message_forward` · `message_reaction` · `message_pin` · `message_star` · `message_delivered` · `message_read` | `message_new` · `message_edited` · `message_deleted` · `message_reaction_updated` · `message_pinned` · `message_starred` |
| **Typing & presence** | `typing_start` · `typing_stop` · `presence_subscribe` · `presence_unsubscribe` | `user_typing` · `presence_update` · `presence_invalidate` |
| **Groups** | `group_create` · `group_update` · `group_add_members` · `group_remove_member` · `group_set_role` · `group_transfer_ownership` · `group_leave` · `group_join` · `group_invite_link` | `group_updated` · `group_member_added` · `group_member_removed` · `group_member_left` · `group_role_updated` |
| **Calls** | `call_initiate` · `call_accept` · `call_reject` · `call_end` · `call_offer` · `call_answer` · `call_ice_candidate` · `call_state` | `call_incoming` · `call_accepted` · `call_rejected` · `call_busy` · `call_ended` · `call_answered_elsewhere` |
| **Notifications** | `notification_read` | `notification_new` · `notification_count_update` |
| **System** | `system_ping` | `session_expired` |

**Rooms are assigned by the server only:** `user:<id>` (all of a user's devices), `session:<id>` (one login, for
instant sign-out) and `conversation:<id>` (after a membership check in MongoDB).

---

## 🧪 Testing

| Layer | Tooling | Runs against |
|-------|---------|--------------|
| **Unit** | Vitest | Pure modules: env, auth primitives, socket infrastructure |
| **Integration** | Vitest + real Socket.IO server + `socket.io-client` | In-memory MongoDB **replica set**: auth, messaging, groups, presence, uploads, calls, ack timeouts |
| **End-to-end** | Playwright (desktop + mobile Chromium) | A running production build with two and three real users |

```bash
npm test                         # unit + integration
npm run test:e2e                 # end-to-end (build first)
TEST_REDIS_URL=redis://localhost:6379 npm run test:integration   # include multi-instance Redis tests
```

> On Windows, start Vitest through `npm test` (or `scripts/vitest.mjs`): a lower-case drive letter in the working
> directory otherwise makes Vitest load its runner twice.

---

## ☁️ Deployment

ConnectSphere needs **persistent Node.js hosting**: a container or VM that keeps running.

> ❗ **Serverless platforms such as Vercel or Netlify Functions are not supported.** Their functions stop after each
> request, so they can't hold Socket.IO connections, and calls, typing and live messages would not work.

**Good hosts:** Render, Railway, Fly.io, DigitalOcean App Platform, AWS ECS / Fargate, Google Cloud Run (with
session affinity), Kubernetes, or any VM with Docker.

**Managed services:** MongoDB Atlas (replica set), Upstash / Redis Cloud, Cloudflare R2, any SMTP provider
(Resend, SendGrid, Amazon SES…), and a TURN service such as Twilio or a self-hosted coturn.

### Docker image

```bash
docker build -t connectsphere --build-arg NEXT_PUBLIC_APP_URL=https://chat.example.com .
docker run -p 3000:3000 --env-file .env connectsphere
```

The image is multi-stage, runs as a non-root user, keeps only production dependencies, starts with
`node dist/server.cjs` (so signals reach Node directly) and has a built-in `HEALTHCHECK` on `/healthz`.

### Production checklist

- [ ] `NODE_ENV=production` and a fresh `SESSION_SECRET` (≥ 32 random characters)
- [ ] `NEXT_PUBLIC_APP_URL` set to the real **https** URL **at build time**
- [ ] MongoDB is a **replica set** (Atlas is one by default)
- [ ] Real Redis (never `memory`)
- [ ] `STORAGE_DRIVER=s3` with R2/S3 credentials (container disks are temporary)
- [ ] SMTP configured, so verification and password-reset e-mails arrive
- [ ] TURN server configured for reliable calls
- [ ] The reverse proxy forwards WebSocket upgrades (`Upgrade` / `Connection` headers) with idle timeouts over 60 s
- [ ] `TRUST_PROXY=true` behind exactly one proxy
- [ ] Load-balancer health check on `/readyz`, with `SHUTDOWN_DRAIN_DELAY_MS` covering the check interval
- [ ] **Sticky sessions** when running several instances with long-polling enabled

---

## 🛡 Security

| Area | Controls |
|------|----------|
| **Configuration** | Zod-validated environment, ≥ 32-character secret, placeholder secret rejected in production |
| **Passwords** | Argon2 hashing, strength rules, reset tokens stored hashed |
| **Sessions** | 256-bit opaque tokens, HMAC-SHA256 at rest, HTTP-only `SameSite=Lax` cookie, `__Secure-` prefix on HTTPS, TTL expiry, instant revocation |
| **CSRF** | State-changing requests must carry an allowlisted `Origin` |
| **Sockets** | Origin allowlist, cookie-only auth, server-owned rooms, event allowlist, Zod validation, per-user rate limit, 100 KB packet cap |
| **HTTP** | Helmet (CSP, `frame-ancestors 'none'`, nosniff, referrer policy, HSTS on HTTPS), `x-powered-by` off, body-size cap |
| **Uploads** | Pre-signed URLs, file-type sniffing, size limits, optional ClamAV scanning |
| **Logging** | pino redacts cookies, auth headers, passwords and tokens |

> 🔒 Messages are encrypted **in transit** with TLS and stored on your own servers. ConnectSphere does **not** provide
> end-to-end encryption.

---

## 🗺 Roadmap

| Phase | Scope | Status |
|-------|-------|--------|
| 1 | Project setup, custom server, MongoDB, Redis, Socket.IO gateway, Docker | ✅ Done |
| 2 | Registration, login, e-mail verification, password reset, profiles, session management | ✅ Done |
| 3 | Private conversations, persisted messages, acks, idempotency, history | ✅ Done |
| 4 | Typing, presence, last seen, delivery and read receipts, reconnection sync | ✅ Done |
| 5 | Groups, roles and permissions, invite links, group notifications | ✅ Done |
| 6 | Media uploads (R2/S3 pre-signed), previews, voice notes | ✅ Done |
| 7 | Edit, delete, reply, forward, reactions, search, pinning, starring | ✅ Done |
| 8 | WebRTC voice/video calls with Socket.IO signaling and TURN | ✅ Done |
| 9 | Security hardening (CSP nonces), scaling, performance, monitoring | 🚧 Planned |
| 10 | Full test coverage, production deployment, documentation | 🚧 Planned |

---

## 🩺 Troubleshooting

| Problem | Fix |
|---------|-----|
| Server exits with `Invalid environment configuration` | Read the listed variables and fix them in `.env`. The most common one is a `SESSION_SECRET` shorter than 32 characters |
| Log warns that MongoDB has no transactions | Your MongoDB is standalone. Use `docker compose up -d`, `npm run dev:memory`, or convert it to a replica set (see Quick start) |
| `/readyz` returns 503 | MongoDB or Redis is unreachable. Check `MONGODB_URI` / `REDIS_URL` and that both services are running |
| Chat loads but messages don't arrive live | The proxy isn't forwarding WebSocket upgrades, or `NEXT_PUBLIC_APP_URL` doesn't match the URL in the browser (origin check) |
| Logged out after every refresh in production | The site isn't served over HTTPS (secure cookies), or `COOKIE_DOMAIN` is wrong |
| Verification / reset e-mails never arrive | `SMTP_HOST` is empty, so e-mails go to the server log. Configure SMTP |
| Calls connect but there's no audio or video | Add a TURN server (`TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`) |
| Port 3000 already in use | Set `PORT` in `.env` |

---

## 📚 Documentation

- [Architecture](docs/ARCHITECTURE.md): process model, real-time pipeline, auth, scaling, shutdown, security baseline, testing
- [Decisions](docs/DECISIONS.md): architecture decision records (ADR-001 to ADR-010)

---

<div align="center">

Built with Next.js, Socket.IO, MongoDB and Redis.

</div>
