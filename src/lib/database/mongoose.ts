import mongoose, { type ClientSession } from "mongoose";
import { globalSingleton } from "@/lib/global-singleton";

/**
 * Connection promises are keyed by the Mongoose module instance. Normally
 * there is exactly one, but a bundler can load a second copy of the package
 * (on Windows, for example, when the same path is reached as both `e:\` and
 * `E:\`). Each copy must then open its own connection instead of trusting
 * another copy's.
 */
const promises = globalSingleton<WeakMap<object, Promise<typeof mongoose>>>("mongo", () => new WeakMap());

mongoose.set("strictQuery", true);

export interface ConnectMongoOptions {
  maxPoolSize?: number;
}

/**
 * Opens (or reuses) the process-wide Mongoose connection.
 *
 * MongoDB is the source of truth for all chat data. Transactions require a
 * replica set; local Docker Compose runs a single-node replica set for that.
 */
export function connectMongo(uri: string, options: ConnectMongoOptions = {}): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === mongoose.ConnectionStates.connected) {
    return Promise.resolve(mongoose);
  }
  const existing = promises.get(mongoose);
  if (existing) return existing;
  const promise = mongoose
    .connect(uri, {
      maxPoolSize: options.maxPoolSize ?? 20,
      minPoolSize: 1,
      serverSelectionTimeoutMS: 10_000,
      socketTimeoutMS: 45_000,
      appName: "connectsphere",
    })
    .catch((error: unknown) => {
      promises.delete(mongoose);
      throw error;
    });
  promises.set(mongoose, promise);
  return promise;
}

export async function disconnectMongo(): Promise<void> {
  promises.delete(mongoose);
  transactionSupport.delete(mongoose.connection);
  await mongoose.disconnect();
}

/** Cached per connection: whether the server can run multi-document transactions. */
const transactionSupport = globalSingleton<WeakMap<object, Promise<boolean>>>("mongo-tx", () => new WeakMap());

/**
 * True when the connected deployment supports transactions (a replica set
 * member or a sharded cluster's mongos). A standalone `mongod`, such as the
 * default Windows/macOS service install, does not.
 */
export function supportsTransactions(): Promise<boolean> {
  const connection = mongoose.connection;
  const cached = transactionSupport.get(connection);
  if (cached) return cached;
  const db = connection.db;
  if (!db) return Promise.resolve(false);
  const check = db
    .admin()
    .command({ hello: 1 })
    .then((hello) => Boolean(hello.setName) || hello.msg === "isdbgrid")
    .catch((error: unknown) => {
      transactionSupport.delete(connection);
      throw error;
    });
  transactionSupport.set(connection, check);
  return check;
}

/**
 * Runs `fn` inside a transaction when the deployment supports one, so its
 * writes commit or roll back together. On a standalone server it runs `fn`
 * without a session instead: the writes still happen, but not atomically.
 * Production deployments must use a replica set (see docs/ARCHITECTURE.md).
 */
export async function runInTransaction<T>(fn: (session: ClientSession | undefined) => Promise<T>): Promise<T> {
  if (await supportsTransactions()) return mongoose.connection.transaction((session) => fn(session));
  return fn(undefined);
}

/** Round-trips a `ping` command; throws if the database is unreachable. */
export async function pingMongo(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db || mongoose.connection.readyState !== mongoose.ConnectionStates.connected) {
    throw new Error("MongoDB is not connected");
  }
  await db.admin().ping();
}
