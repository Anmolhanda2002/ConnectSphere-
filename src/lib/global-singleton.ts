/**
 * Process-wide singletons.
 *
 * The custom server (`server.ts`, loaded by Node/tsx) and Next.js route
 * handlers (bundled by Turbopack) each get their own copy of every module, so
 * module-level variables are not shared between them. Values that must be
 * shared — database connections, Redis clients, the Socket.IO server — are
 * stored on `globalThis` under a registered symbol instead.
 */
export function globalSingleton<T>(key: string, factory: () => T): T {
  const symbol = Symbol.for(`connectsphere.${key}`);
  const store = globalThis as unknown as Record<symbol, T | undefined>;
  let value = store[symbol];
  if (value === undefined) {
    value = factory();
    store[symbol] = value;
  }
  return value;
}
