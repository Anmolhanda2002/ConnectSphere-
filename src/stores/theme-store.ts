import { create } from "zustand";
import {
  ACCENTS,
  ACCENT_STORAGE_KEY,
  THEME_MODES,
  THEME_STORAGE_KEY,
  applyTheme,
  type Accent,
  type ThemeMode,
} from "@/lib/theme";

interface ThemeState {
  mode: ThemeMode;
  accent: Accent;
  hydrated: boolean;
  hydrate: () => void;
  setMode: (mode: ThemeMode) => void;
  setAccent: (accent: Accent) => void;
}

function readStorage<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the theme still applies for this visit.
  }
}

/**
 * Per-device appearance preference. Phase 2 also syncs it to the user's
 * server-side settings so it follows them across devices.
 */
export const useThemeStore = create<ThemeState>()((set, get) => ({
  mode: "system",
  accent: "blue",
  hydrated: false,
  hydrate: () => {
    if (get().hydrated) return;
    set({
      mode: readStorage(THEME_STORAGE_KEY, THEME_MODES, "system"),
      accent: readStorage(ACCENT_STORAGE_KEY, ACCENTS, "blue"),
      hydrated: true,
    });
  },
  setMode: (mode) => {
    writeStorage(THEME_STORAGE_KEY, mode);
    set({ mode });
    applyTheme(mode, get().accent);
  },
  setAccent: (accent) => {
    writeStorage(ACCENT_STORAGE_KEY, accent);
    set({ accent });
    applyTheme(get().mode, accent);
  },
}));
