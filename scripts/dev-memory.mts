/**
 * `npm run dev:memory` — run ConnectSphere without MongoDB or Redis installed,
 * whatever .env.local says. Same as `npm run dev` with MONGODB_URI=memory and
 * REDIS_URL=memory (see src/server/dev/embedded-stores.ts).
 */
process.env.MONGODB_URI = "memory";
process.env.REDIS_URL = "memory";
await import("../server");
