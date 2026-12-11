import type { IncomingMessage, ServerResponse } from "node:http";
import { HEALTH_PATHS } from "@/server/config/constants";

export type DependencyCheck = () => Promise<void>;

export interface ReadinessReport {
  status: "ready" | "not_ready" | "draining";
  instanceId: string;
  uptimeSeconds: number;
  checks: Record<string, { ok: boolean; latencyMs: number; error?: string }>;
}

const CHECK_TIMEOUT_MS = 2_000;

function withTimeout(check: DependencyCheck): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out")), CHECK_TIMEOUT_MS);
    check().then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

export async function getReadiness(
  checks: Record<string, DependencyCheck>,
  state: { draining: boolean; instanceId: string },
): Promise<ReadinessReport> {
  const entries = await Promise.all(
    Object.entries(checks).map(async ([name, check]) => {
      const started = performance.now();
      try {
        await withTimeout(check);
        return [name, { ok: true, latencyMs: Math.round(performance.now() - started) }] as const;
      } catch (err) {
        return [
          name,
          {
            ok: false,
            latencyMs: Math.round(performance.now() - started),
            error: err instanceof Error ? err.message : "failed",
          },
        ] as const;
      }
    }),
  );

  const results = Object.fromEntries(entries);
  const healthy = entries.every(([, result]) => result.ok);
  return {
    status: state.draining ? "draining" : healthy ? "ready" : "not_ready",
    instanceId: state.instanceId,
    uptimeSeconds: Math.round(process.uptime()),
    checks: results,
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

/**
 * Handles `/healthz` (liveness: the process can serve requests) and
 * `/readyz` (readiness: dependencies reachable and not shutting down).
 * Answered before Next.js so they stay cheap and work while draining.
 * Returns true when the request was handled.
 */
export function handleHealthRequest(
  req: IncomingMessage,
  res: ServerResponse,
  checks: Record<string, DependencyCheck>,
  state: { draining: boolean; instanceId: string },
): boolean {
  const path = req.url?.split("?")[0];
  if (req.method !== "GET" && req.method !== "HEAD") return false;

  if (path === HEALTH_PATHS.liveness) {
    sendJson(res, 200, { status: "ok" });
    return true;
  }
  if (path === HEALTH_PATHS.readiness) {
    void getReadiness(checks, state).then((report) =>
      sendJson(res, report.status === "ready" ? 200 : 503, report),
    );
    return true;
  }
  return false;
}
