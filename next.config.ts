import type { NextConfig } from "next";

/**
 * Next.js runs inside the custom server (server.ts), not `next start`.
 * Do not enable `output: "standalone"`: it generates its own server.js and
 * does not trace the custom server.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // The signed-in app renders on the client after the session check, so
    // implicit instant-navigation validation of every page only produces
    // dev-overlay noise. Validate just the segments that opt in via `instant`.
    instantInsights: { validationLevel: "manual-warning" },
  },
  // Loaded from node_modules at runtime instead of being bundled into route handlers.
  serverExternalPackages: ["mongoose", "ioredis", "pino", "pino-pretty", "socket.io", "@socket.io/redis-adapter"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
