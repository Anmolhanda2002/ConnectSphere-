import type { ReactNode } from "react";
import { SettingsShell } from "@/components/settings/settings-shell";

// Client-rendered navigation (highlights the current section): opt out of
// instant-navigation validation, which needs a server-rendered segment.
export const instant = false;

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <SettingsShell>{children}</SettingsShell>;
}
