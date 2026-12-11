"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ThemeMode } from "@/lib/theme";
import { useThemeStore } from "@/stores/theme-store";

const NEXT_MODE: Record<ThemeMode, ThemeMode> = { light: "dark", dark: "system", system: "light" };
const LABEL: Record<ThemeMode, string> = { light: "Light theme", dark: "Dark theme", system: "System theme" };

/** Cycles light → dark → system. */
export function ThemeToggle() {
  const mode = useThemeStore((s) => s.mode);
  const hydrated = useThemeStore((s) => s.hydrated);
  const setMode = useThemeStore((s) => s.setMode);
  const Icon = mode === "light" ? Sun : mode === "dark" ? Moon : Monitor;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${LABEL[mode]} (click to change)`}
          onClick={() => setMode(NEXT_MODE[mode])}
          disabled={!hydrated}
        >
          <Icon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{LABEL[mode]}</TooltipContent>
    </Tooltip>
  );
}
