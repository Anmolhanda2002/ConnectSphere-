"use client";

import { Bell, ChevronRight, Lock, LogOut, Palette, Shield, UserRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { SignOutDialog } from "@/components/auth/sign-out-dialog";
import { UserAvatar } from "@/components/common/user-avatar";
import { useMe } from "@/hooks/use-me";

export const SETTINGS_NAV = [
  { href: "/settings", label: "Appearance", description: "Theme and accent colour", icon: Palette },
  { href: "/settings/profile", label: "Profile", description: "Name, photo, bio", icon: UserRound },
  { href: "/settings/privacy", label: "Privacy", description: "Last seen and online status", icon: Lock },
  { href: "/settings/notifications", label: "Notifications", description: "Alerts, sounds and previews", icon: Bell },
  { href: "/settings/security", label: "Security", description: "Password, sessions, account", icon: Shield },
] as const;

/** Sign-out entry at the bottom of the desktop settings menu. */
export function SettingsSignOut() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-destructive hover:bg-destructive/10"
      >
        <LogOut className="size-4" />
        Sign out
      </button>
      <SignOutDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/** Settings index shown on small screens: account card, sections, sign out. */
export function SettingsMobileNav() {
  const { data: me } = useMe();
  const [signOutOpen, setSignOutOpen] = useState(false);

  return (
    <div className="mb-6 space-y-4 lg:hidden">
      {me && (
        <Link href="/settings/profile" className="flex items-center gap-3 rounded-2xl border bg-surface p-4">
          <UserAvatar id={me.id} name={me.name} src={me.avatarUrl} size="lg" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{me.name}</span>
            <span className="block truncate text-sm text-muted-foreground">@{me.username}</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </Link>
      )}

      <ul className="divide-y rounded-2xl border bg-surface">
        {SETTINGS_NAV.slice(1).map(({ href, label, description, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex items-center gap-3 px-4 py-3">
              <Icon className="size-5 text-primary" />
              <span className="flex-1">
                <span className="block text-sm font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">{description}</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>

      <button
        type="button"
        onClick={() => setSignOutOpen(true)}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border bg-surface px-4 py-3 text-sm font-medium text-destructive"
      >
        <LogOut className="size-4" />
        Sign out
      </button>
      <SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} />
    </div>
  );
}
