"use client";

import { Check, Monitor, Moon, Sun } from "lucide-react";
import { PageShell } from "@/components/layout/page-shell";
import { Section, useUpdateSettings } from "@/components/settings/settings-ui";
import { useSettings } from "@/hooks/use-me";
import { ACCENTS, type Accent, type ThemeMode } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/stores/theme-store";
import { SettingsMobileNav } from "@/components/settings/settings-nav";

const MODES: Array<{ value: ThemeMode; label: string; icon: typeof Sun }> = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

// Swatch classes are literal so Tailwind generates them; they mirror the accent presets in globals.css.
const ACCENT_SWATCH: Record<Accent, string> = {
  blue: "bg-avatar-1",
  violet: "bg-avatar-3",
  emerald: "bg-avatar-6",
  rose: "bg-avatar-4",
  amber: "bg-avatar-7",
};

export default function AppearanceSettingsPage() {
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  const mode = useThemeStore((s) => s.mode);
  const accent = useThemeStore((s) => s.accent);
  const setMode = useThemeStore((s) => s.setMode);
  const setAccent = useThemeStore((s) => s.setAccent);

  return (
    <PageShell title="Appearance" description="Choose how ConnectSphere looks on all your devices">
      <SettingsMobileNav />
      <Section title="Theme">
        <div className="grid grid-cols-3 gap-3">
          {MODES.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setMode(value);
                update.mutate({ appearance: { mode: value } });
              }}
              aria-pressed={mode === value}
              className={cn(
                "flex flex-col items-center gap-2 rounded-xl border p-4 text-sm transition-colors hover:bg-accent",
                mode === value && "border-primary bg-accent text-accent-foreground",
              )}
            >
              <Icon className="size-5" />
              {label}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Accent colour" description="Used for buttons, your message bubbles and highlights.">
        <div className="flex flex-wrap gap-3">
          {ACCENTS.map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setAccent(value);
                update.mutate({ appearance: { accent: value } });
              }}
              aria-label={`${value} accent`}
              aria-pressed={accent === value}
              className={cn(
                "flex size-11 items-center justify-center rounded-full text-white ring-offset-2 ring-offset-surface transition-transform hover:scale-105",
                ACCENT_SWATCH[value],
                accent === value && "ring-2 ring-foreground",
              )}
            >
              {accent === value && <Check className="size-5" />}
            </button>
          ))}
        </div>
        {!settings && <p className="text-xs text-muted-foreground">Loading saved preferences…</p>}
      </Section>
    </PageShell>
  );
}
