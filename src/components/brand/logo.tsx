import { cn } from "@/lib/utils";

/** ConnectSphere mark: a sphere crossed by an orbit, with a node on the orbit. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-8", className)}>
      <defs>
        <linearGradient id="cs-mark" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--primary)" />
          <stop offset="1" stopColor="var(--highlight)" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="11" fill="url(#cs-mark)" />
      <ellipse
        cx="16"
        cy="16"
        rx="14.5"
        ry="5.5"
        transform="rotate(-28 16 16)"
        fill="none"
        stroke="var(--foreground)"
        strokeOpacity="0.85"
        strokeWidth="1.6"
      />
      <circle cx="27.2" cy="10.2" r="2.4" fill="var(--highlight)" stroke="var(--background)" strokeWidth="1.2" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-lg font-semibold tracking-tight">ConnectSphere</span>
    </span>
  );
}
