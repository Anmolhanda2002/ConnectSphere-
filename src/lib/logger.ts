import pino, { type Logger } from "pino";
import { getEnv } from "@/server/config/env";
import { globalSingleton } from "@/lib/global-singleton";

export type { Logger };

const REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  "headers.cookie",
  "*.password",
  "*.passwordHash",
  "*.token",
  "*.sessionToken",
];

function buildLogger(): Logger {
  const env = getEnv();
  return pino({
    level: env.LOG_LEVEL,
    base: { service: "connectsphere", instance: env.INSTANCE_ID },
    redact: { paths: REDACT_PATHS, censor: "[redacted]" },
    timestamp: pino.stdTimeFunctions.isoTime,
    ...(env.LOG_PRETTY
      ? { transport: { target: "pino-pretty", options: { colorize: true, ignore: "pid,hostname,service" } } }
      : {}),
  });
}

/** Shared application logger. Use `.child({ module })` for scoped loggers. */
export function getLogger(): Logger {
  return globalSingleton("logger", buildLogger);
}
