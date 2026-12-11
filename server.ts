/**
 * ConnectSphere entry point: Next.js + Socket.IO on one persistent Node.js process.
 *
 *   development: `npm run dev`   (tsx, Next.js dev server with HMR)
 *   production:  `npm run build && npm start`   (bundled to dist/server.cjs)
 */
import { loadEnvConfig } from "@next/env";

// Load .env files the same way `next dev` / `next start` would, before any
// module reads process.env.
loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

async function main(): Promise<void> {
  // MONGODB_URI=memory / REDIS_URL=memory: embedded stand-ins for local development.
  if (process.env.MONGODB_URI === "memory" || process.env.REDIS_URL === "memory") {
    const { startEmbeddedStores } = await import("./src/server/dev/embedded-stores");
    await startEmbeddedStores();
  }
  const { startAppServer } = await import("./src/server/app-server");
  await startAppServer();
}

main().catch((error: unknown) => {
  // The logger may not exist yet (e.g. invalid environment), so use stderr.
  console.error("\nConnectSphere failed to start:\n", error instanceof Error ? error.message : error, "\n");
  if (error instanceof Error && error.name === "EnvValidationError") {
    console.error(
      "Fix: copy .env.example to .env.local and fill it in (see README → Getting started).\n" +
        "No MongoDB/Redis installed? Run `npm run dev:memory` instead.\n",
    );
  } else if (error instanceof Error) {
    console.error(error.stack);
  }
  process.exit(1);
});
