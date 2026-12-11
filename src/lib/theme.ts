export const THEME_MODES = ["light", "dark", "system"] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const ACCENTS = ["blue", "violet", "emerald", "rose", "amber"] as const;
export type Accent = (typeof ACCENTS)[number];

export const THEME_STORAGE_KEY = "cs-theme";
export const ACCENT_STORAGE_KEY = "cs-accent";

/**
 * Runs in <head> before first paint so the page never flashes the wrong theme.
 * Kept dependency-free and tiny; it mirrors `applyTheme` below.
 */
export const themeInitScript = `(function(){try{var d=document.documentElement;var t=localStorage.getItem("${THEME_STORAGE_KEY}")||"system";var a=localStorage.getItem("${ACCENT_STORAGE_KEY}");var dark=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);d.classList.toggle("dark",dark);if(a&&a!=="blue")d.dataset.accent=a;}catch(e){}})();`;

export function resolveDark(mode: ThemeMode): boolean {
  if (mode === "system") return window.matchMedia("(prefers-color-scheme: dark)").matches;
  return mode === "dark";
}

export function applyTheme(mode: ThemeMode, accent: Accent): void {
  const root = document.documentElement;
  root.classList.toggle("dark", resolveDark(mode));
  if (accent === "blue") delete root.dataset.accent;
  else root.dataset.accent = accent;
}
