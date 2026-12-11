"use client";

import { useEffect, type ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo";
import { CallOverlay } from "@/components/calls/call-overlay";
import { useMe, useSettings } from "@/hooks/use-me";
import { followSignOutInOtherTabs, signOut } from "@/lib/auth/sign-out";
import { RealtimeBridge } from "@/lib/realtime/realtime-bridge";
import { SocketProvider } from "@/lib/socket/socket-provider";
import { useThemeStore } from "@/stores/theme-store";
import { AppShell } from "./app-shell";

/**
 * Root of every signed-in page. Confirms the session with the API, then
 * opens the single Socket.IO connection for this tab.
 */
export function AuthenticatedApp({ children }: { children: ReactNode }) {
  const { data: me, isLoading, isError } = useMe();
  const { data: settings } = useSettings(!!me);
  const setMode = useThemeStore((s) => s.setMode);
  const setAccent = useThemeStore((s) => s.setAccent);

  // The cookie exists (proxy let us in) but the session is invalid: clear it.
  useEffect(() => {
    if (isLoading || me) return;
    if (me === null) {
      // Clears the stale cookie, then lands on sign-in with an explanation.
      void signOut({ reason: "expired" });
    }
  }, [me, isLoading]);

  useEffect(() => followSignOutInOtherTabs(), []);

  // Appearance follows the account across devices.
  useEffect(() => {
    if (!settings) return;
    setMode(settings.appearance.mode);
    setAccent(settings.appearance.accent);
  }, [settings, setMode, setAccent]);

  if (!me) {
    return (
      <div className="flex min-h-dvh items-center justify-center" aria-busy="true">
        <div className="flex flex-col items-center gap-4">
          <LogoMark className="size-12 animate-pulse" />
          {isError && <p className="text-sm text-muted-foreground">Can&apos;t reach ConnectSphere. Retrying…</p>}
        </div>
      </div>
    );
  }

  return (
    <SocketProvider
      enabled
      // The server ended this session (signed out elsewhere, password changed,
      // or it expired): it's already revoked, so just clean up locally.
      // A short grace period lets a sign-out broadcast from another tab win,
      // so the user sees "signed out" rather than "session ended".
      onAuthLost={() => window.setTimeout(() => void signOut({ reason: "expired", revoke: false }), 400)}
    >
      <RealtimeBridge userId={me.id} />
      <AppShell me={me}>{children}</AppShell>
      <CallOverlay />
    </SocketProvider>
  );
}
