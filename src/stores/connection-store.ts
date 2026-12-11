import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";

export type ConnectionStatus =
  /** Not started (signed out, or before the provider mounts). */
  | "idle"
  | "connecting"
  | "connected"
  /** Lost the connection; the client is retrying automatically. */
  | "reconnecting"
  /** Browser reports no network; retries resume when it comes back. */
  | "offline"
  /** Handshake refused: no valid session. Requires signing in again. */
  | "unauthorized"
  /** Session expired or was revoked while connected. */
  | "session_expired";

export interface ConnectionState {
  status: ConnectionStatus;
  reconnectAttempt: number;
  transport: string | null;
  lastConnectedAt: number | null;
  lastError: string | null;
}

export interface ConnectionActions {
  set: (patch: Partial<ConnectionState>) => void;
  reset: () => void;
}

const initialState: ConnectionState = {
  status: "idle",
  reconnectAttempt: 0,
  transport: null,
  lastConnectedAt: null,
  lastError: null,
};

export type ConnectionStore = ReturnType<typeof createConnectionStore>;

export function createConnectionStore() {
  return createStore<ConnectionState & ConnectionActions>()((set) => ({
    ...initialState,
    set: (patch) => set(patch),
    reset: () => set(initialState),
  }));
}

/** Application-wide connection state, written only by the socket provider. */
export const connectionStore = createConnectionStore();

export function useConnectionState<T>(selector: (state: ConnectionState) => T): T {
  return useStore(connectionStore, selector);
}
