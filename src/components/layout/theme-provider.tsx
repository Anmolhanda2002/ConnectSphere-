"use client";

import { useEffect, type ReactNode } from "react";
import { applyTheme } from "@/lib/theme";
import { useThemeStore } from "@/stores/theme-store";

/** Loads the saved appearance and follows OS theme changes while in "system" mode. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const mode = useThemeStore((s) => s.mode);
  const accent = useThemeStore((s) => s.accent);
  const hydrate = useThemeStore((s) => s.hydrate);

  useEffect(() => hydrate(), [hydrate]);

  useEffect(() => {
    if (mode !== "system") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme("system", accent);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, [mode, accent]);

  return children;
}
