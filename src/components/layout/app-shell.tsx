"use client";

import { LogOut, MessageCircle, Phone, Settings, UserRound, Users, UsersRound } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { SignOutDialog } from "@/components/auth/sign-out-dialog";
import { LogoMark } from "@/components/brand/logo";
import { UserAvatar } from "@/components/common/user-avatar";
import { NotificationsButton } from "@/components/notifications/notifications-button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/stores/chat-store";
import type { MeDTO } from "@/types/chat";
import { ConnectionBanner } from "./connection-banner";
import { ThemeToggle } from "./theme-toggle";

const NAV = [
  { href: "/chat", label: "Chats", icon: MessageCircle },
  { href: "/groups", label: "Groups", icon: UsersRound },
  { href: "/contacts", label: "Contacts", icon: Users },
  { href: "/calls", label: "Calls", icon: Phone },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

function useUnreadTotal(): number {
  return useChatStore((s) =>
    Object.values(s.conversations).reduce(
      (sum, c) => sum + (c.mutedUntil && new Date(c.mutedUntil) > new Date() ? 0 : c.unreadCount > 0 ? 1 : 0),
      0,
    ),
  );
}

export function AppShell({ me, children }: { me: MeDTO; children: ReactNode }) {
  const pathname = usePathname();
  const unread = useUnreadTotal();
  const [signOutOpen, setSignOutOpen] = useState(false);
  const inConversation = /^\/chat\/[^/]+/.test(pathname);

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      {/* Desktop navigation rail */}
      <nav aria-label="Main" className="hidden w-[72px] shrink-0 flex-col items-center gap-2 border-r bg-sidebar py-4 md:flex">
        <Link href="/chat" aria-label="ConnectSphere home" className="mb-3">
          <LogoMark className="size-9" />
        </Link>
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Tooltip key={href}>
              <TooltipTrigger asChild>
                <Link
                  href={href}
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex size-11 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
                    active && "bg-accent text-primary",
                  )}
                >
                  <Icon className="size-5" />
                  {href === "/chat" && unread > 0 && (
                    <Badge className="absolute -top-1 -right-1 h-5 min-w-5 px-1 text-[10px]">{unread > 99 ? "99+" : unread}</Badge>
                  )}
                </Link>
              </TooltipTrigger>
              <TooltipContent side="right">{label}</TooltipContent>
            </Tooltip>
          );
        })}
        <div className="mt-auto flex flex-col items-center gap-2">
          <NotificationsButton />
          <ThemeToggle />
          <ProfileMenu me={me} onSignOut={() => setSignOutOpen(true)} />
        </div>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <ConnectionBanner />
        <div className="flex min-h-0 flex-1">{children}</div>

        {/* Mobile bottom navigation (hidden inside an open conversation) */}
        <nav
          aria-label="Main"
          className={cn(
            "grid shrink-0 grid-cols-5 border-t bg-sidebar pb-[env(safe-area-inset-bottom)] md:hidden",
            inConversation && "hidden",
          )}
        >
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn("relative flex flex-col items-center gap-0.5 py-2 text-[11px] text-muted-foreground", active && "text-primary")}
              >
                <Icon className="size-5" />
                {label}
                {href === "/chat" && unread > 0 && (
                  <Badge className="absolute top-1 left-1/2 ml-1.5 h-4 min-w-4 px-1 text-[10px]">{unread > 99 ? "99+" : unread}</Badge>
                )}
              </Link>
            );
          })}
        </nav>
      </div>
      <SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} />
    </div>
  );
}

function ProfileMenu({ me, onSignOut }: { me: MeDTO; onSignOut: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Account menu">
        <UserAvatar id={me.id} name={me.name} src={me.avatarUrl} size="md" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate font-medium">{me.name}</p>
          <p className="truncate text-xs text-muted-foreground">@{me.username}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings/profile">
            <UserRound /> Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings /> Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSignOut} variant="destructive">
          <LogOut /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
