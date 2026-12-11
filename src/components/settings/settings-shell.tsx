"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { SETTINGS_NAV, SettingsSignOut } from "@/components/settings/settings-nav";
import { cn } from "@/lib/utils";

export function SettingsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div className="flex min-w-0 flex-1 overflow-hidden">
      <nav aria-label="Settings" className="hidden w-64 shrink-0 border-r bg-sidebar p-3 lg:block">
        <h1 className="px-3 pt-1 pb-3 text-xl font-semibold tracking-tight">Settings</h1>
        {SETTINGS_NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={pathname === href ? "page" : undefined}
            className={cn(
              "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm hover:bg-accent",
              pathname === href && "bg-accent font-medium text-accent-foreground",
            )}
          >
            <Icon className="size-4" />
            {label}
          </Link>
        ))}
        <div className="mt-3 border-t pt-3">
          <SettingsSignOut />
        </div>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
