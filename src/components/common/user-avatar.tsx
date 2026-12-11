"use client";

import { Users } from "lucide-react";
import { useState } from "react";
import { colorSlot, initials } from "@/lib/format";
import { cn } from "@/lib/utils";

// Literal class names so Tailwind generates them.
const BG: Record<number, string> = {
  1: "bg-avatar-1",
  2: "bg-avatar-2",
  3: "bg-avatar-3",
  4: "bg-avatar-4",
  5: "bg-avatar-5",
  6: "bg-avatar-6",
  7: "bg-avatar-7",
  8: "bg-avatar-8",
};

export const TEXT_COLOR: Record<number, string> = {
  1: "text-avatar-1",
  2: "text-avatar-2",
  3: "text-avatar-3",
  4: "text-avatar-4",
  5: "text-avatar-5",
  6: "text-avatar-6",
  7: "text-avatar-7",
  8: "text-avatar-8",
};

const SIZES = {
  xs: "size-6 text-[10px]",
  sm: "size-8 text-xs",
  md: "size-10 text-sm",
  lg: "size-12 text-base",
  xl: "size-20 text-2xl",
  "2xl": "size-28 text-3xl",
} as const;

export interface UserAvatarProps {
  id: string;
  name: string;
  src?: string | null;
  size?: keyof typeof SIZES;
  online?: boolean | null;
  group?: boolean;
  className?: string;
}

export function UserAvatar({ id, name, src, size = "md", online, group, className }: UserAvatarProps) {
  const [failed, setFailed] = useState(false);
  const showImage = src && !failed;
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <span
        className={cn(
          "inline-flex items-center justify-center overflow-hidden rounded-full font-semibold text-white select-none",
          SIZES[size],
          !showImage && BG[colorSlot(id)],
        )}
      >
        {showImage ? (
          // Signed, short-lived URLs: next/image caching would not help here.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" className="size-full object-cover" onError={() => setFailed(true)} loading="lazy" />
        ) : group ? (
          <Users className="size-1/2" aria-hidden />
        ) : (
          initials(name)
        )}
      </span>
      {online && (
        <span
          className={cn(
            "absolute right-0 bottom-0 block rounded-full bg-presence-online ring-2 ring-background",
            size === "xs" || size === "sm" ? "size-2" : size === "xl" || size === "2xl" ? "size-4" : "size-2.5",
          )}
          aria-label="Online"
        />
      )}
    </span>
  );
}
