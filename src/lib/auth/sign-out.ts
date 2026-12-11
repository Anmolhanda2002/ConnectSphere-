"use client";

import { api } from "@/lib/api-client";
import { declineCall, endCall } from "@/lib/calls/call-manager";
import { destroyBrowserSocket } from "@/lib/socket/socket-client";
import { useCallStore } from "@/stores/call-store";
import { useChatStore } from "@/stores/chat-store";
import type { SignOutReason } from "./sign-out-notices";

export type { SignOutReason };

let inProgress = false;

const CHANNEL = "cs-auth";

function broadcast(): void {
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage({ type: "signed_out" });
    channel.close();
  } catch {
    // Older browsers: other tabs still sign out when their connection is revoked.
  }
}

/**
 * Signs this tab out too when the user signs out in another tab of the same
 * browser. Returns an unsubscribe function.
 */
export function followSignOutInOtherTabs(): () => void {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent<{ type?: string }>) => {
    if (event.data?.type === "signed_out") void signOut({ revoke: false, notify: false });
  };
  return () => channel.close();
}

/** Removes everything this browser kept for the signed-in account. */
function clearLocalAccountData(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      // Unsent messages (outbox) belong to the account, not the device.
      if (key?.startsWith("cs-outbox:")) localStorage.removeItem(key);
    }
  } catch {
    // Storage can be unavailable (private mode); nothing to clear then.
  }
  useChatStore.getState().reset();
}

/**
 * Signs the user out of this browser:
 *  1. hangs up an active call so the other person isn't left waiting,
 *  2. revokes the session on the server (which also disconnects this
 *     session's other tabs),
 *  3. closes the live connection and wipes local account data,
 *  4. does a full page load to the sign-in page, so no chat state from the
 *     previous account survives in memory.
 *
 * Pass `revoke: false` when the server already ended the session. A user
 * initiated sign-out is broadcast to this browser's other tabs (`notify`).
 */
export async function signOut({
  reason = "signed_out",
  revoke = true,
  notify = reason === "signed_out",
}: { reason?: SignOutReason; revoke?: boolean; notify?: boolean } = {}) {
  if (inProgress) return;
  inProgress = true;
  try {
    const call = useCallStore.getState().call;
    if (call?.status === "incoming") await declineCall().catch(() => undefined);
    else if (call && call.status !== "ended") await endCall("hangup").catch(() => undefined);
    if (revoke) await api.post("/api/auth/logout").catch(() => undefined);
  } finally {
    if (notify) broadcast();
    destroyBrowserSocket();
    clearLocalAccountData();
    window.location.replace(`/login?${new URLSearchParams({ reason })}`);
  }
}
