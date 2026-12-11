import mongoose, { type Model, type Schema } from "mongoose";

/**
 * Registers a model once per process. Route handlers (bundled by Turbopack)
 * and the custom server import model files separately, and dev HMR re-runs
 * them, so `mongoose.model()` must not be called twice for the same name.
 */
export function defineModel<T>(name: string, schema: Schema<T>): Model<T> {
  return (mongoose.models[name] as Model<T> | undefined) ?? mongoose.model<T>(name, schema);
}

export type { Types } from "mongoose";
