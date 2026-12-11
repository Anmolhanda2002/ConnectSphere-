"use client";

import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { connectionStore } from "@/stores/connection-store";
import { getBrowserSocket } from "./socket-client";
import type { AppClientSocket } from "./socket-events";
import { attachConnectionLifecycle, type ConnectionLifecycleHooks } from "./socket-reconnect";

const SocketContext = createContext<AppClientSocket | null>(null);

// The socket instance never changes once created, so there is nothing to subscribe to.
const subscribeNever = () => () => {};

export interface SocketProviderProps extends ConnectionLifecycleHooks {
  /** Connect only for signed-in users; the server rejects anonymous handshakes anyway. */
  enabled: boolean;
  children: ReactNode;
}

/**
 * Owns the tab's single Socket.IO connection. Mount once, high in the
 * authenticated layout; read it anywhere below with {@link useSocket}.
 */
export function SocketProvider({ enabled, children, onConnected, onAuthLost }: SocketProviderProps) {
  // null during server rendering; the tab's singleton in the browser.
  const socket = useSyncExternalStore(
    subscribeNever,
    () => (enabled ? getBrowserSocket() : null),
    () => null,
  );

  useEffect(() => {
    if (!enabled) return;
    const instance = getBrowserSocket();
    const detach = attachConnectionLifecycle(instance, connectionStore, { onConnected, onAuthLost });
    connectionStore.getState().set({ status: "connecting" });
    instance.connect();

    return () => {
      detach();
      instance.disconnect();
      connectionStore.getState().reset();
    };
    // Hooks are read once per connection lifecycle; changing them should not reconnect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
}

/** The tab's socket, or null while signed out / not yet connected. */
export function useSocket(): AppClientSocket | null {
  return useContext(SocketContext);
}
