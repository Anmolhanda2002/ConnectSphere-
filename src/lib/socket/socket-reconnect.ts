import type { ConnectionStore } from "@/stores/connection-store";
import type { AppClientSocket, HandshakeErrorData } from "./socket-events";

export interface ConnectionLifecycleHooks {
  /**
   * Runs after every successful (re)connection. Later phases use it to
   * re-sync missed messages, unread counts and pending sends from MongoDB —
   * Socket.IO's own recovery is never relied on for correctness.
   */
  onConnected?: (info: { isReconnect: boolean }) => void;
  /** The server refused or ended the session; the UI should send the user to sign in. */
  onAuthLost?: (reason: "unauthorized" | "session_expired") => void;
}

const RETRY_AFTER_SERVER_ERROR_MS = 5_000;

function isHandshakeError(err: unknown): err is Error & { data: HandshakeErrorData } {
  return err instanceof Error && typeof (err as { data?: { code?: unknown } }).data?.code === "string";
}

/**
 * Wires socket lifecycle events into the connection store and decides when
 * to reconnect. Returns a cleanup function.
 *
 * Socket.IO retries transport failures automatically but NOT handshake
 * rejections or server-initiated disconnects, so those are handled here.
 */
export function attachConnectionLifecycle(
  socket: AppClientSocket,
  store: ConnectionStore,
  hooks: ConnectionLifecycleHooks = {},
): () => void {
  const update = store.getState().set;
  let hasConnectedBefore = false;
  let authLost = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleRetry = (ms: number) => {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      if (!socket.connected && !authLost) socket.connect();
    }, ms);
  };

  const onConnect = () => {
    authLost = false;
    update({
      status: "connected",
      reconnectAttempt: 0,
      lastError: null,
      lastConnectedAt: Date.now(),
      transport: socket.io.engine?.transport.name ?? null,
    });
    hooks.onConnected?.({ isReconnect: hasConnectedBefore });
    hasConnectedBefore = true;
    socket.io.engine?.once("upgrade", (transport: { name: string }) => update({ transport: transport.name }));
  };

  const onDisconnect = (reason: string) => {
    if (authLost) return;
    if (reason === "io client disconnect") {
      update({ status: "idle", transport: null });
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      update({ status: "offline", transport: null });
      return;
    }
    update({ status: socket.active ? "reconnecting" : "connecting", transport: null, lastError: reason });
    // "io server disconnect" is not retried automatically by Socket.IO.
    if (!socket.active) scheduleRetry(RETRY_AFTER_SERVER_ERROR_MS);
  };

  const onConnectError = (err: Error) => {
    if (isHandshakeError(err) && (err.data.code === "UNAUTHORIZED" || err.data.code === "FORBIDDEN")) {
      authLost = true;
      update({ status: "unauthorized", lastError: err.message });
      hooks.onAuthLost?.("unauthorized");
      return;
    }
    update({ status: hasConnectedBefore ? "reconnecting" : "connecting", lastError: err.message });
    // Middleware errors (e.g. auth backend briefly down) are not retried by Socket.IO.
    if (!socket.active) scheduleRetry(RETRY_AFTER_SERVER_ERROR_MS);
  };

  const onSessionExpired = () => {
    authLost = true;
    update({ status: "session_expired", transport: null });
    hooks.onAuthLost?.("session_expired");
  };

  const onReconnectAttempt = (attempt: number) => update({ status: "reconnecting", reconnectAttempt: attempt });

  const onOnline = () => {
    if (!socket.connected && !authLost) {
      update({ status: "connecting" });
      socket.connect();
    }
  };
  const onOffline = () => {
    if (!authLost) update({ status: "offline", transport: null });
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") onOnline();
  };

  socket.on("connect", onConnect);
  socket.on("disconnect", onDisconnect);
  socket.on("connect_error", onConnectError);
  socket.on("session_expired", onSessionExpired);
  socket.io.on("reconnect_attempt", onReconnectAttempt);

  const hasWindow = typeof window !== "undefined";
  if (hasWindow) {
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    document.addEventListener("visibilitychange", onVisible);
  }

  return () => {
    clearTimeout(retryTimer);
    socket.off("connect", onConnect);
    socket.off("disconnect", onDisconnect);
    socket.off("connect_error", onConnectError);
    socket.off("session_expired", onSessionExpired);
    socket.io.off("reconnect_attempt", onReconnectAttempt);
    if (hasWindow) {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      document.removeEventListener("visibilitychange", onVisible);
    }
  };
}
