import { format, formatDistanceToNowStrict, isSameDay, isThisWeek, isThisYear, isToday, isYesterday } from "date-fns";

/** Sidebar timestamp: time today, weekday this week, otherwise a short date. */
export function formatListTime(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return format(d, "HH:mm");
  if (isYesterday(d)) return "Yesterday";
  if (isThisWeek(d, { weekStartsOn: 1 })) return format(d, "EEE");
  if (isThisYear(d)) return format(d, "d MMM");
  return format(d, "dd/MM/yy");
}

export function formatMessageTime(iso: string): string {
  return format(new Date(iso), "HH:mm");
}

export function formatDateSeparator(iso: string): string {
  const d = new Date(iso);
  if (isToday(d)) return "Today";
  if (isYesterday(d)) return "Yesterday";
  if (isThisWeek(d, { weekStartsOn: 1 })) return format(d, "EEEE");
  if (isThisYear(d)) return format(d, "EEEE, d MMMM");
  return format(d, "d MMMM yyyy");
}

export function sameDay(a: string, b: string): boolean {
  return isSameDay(new Date(a), new Date(b));
}

export function formatLastSeen(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Date.now() - d.getTime() < 60_000) return "last seen just now";
  if (isToday(d)) return `last seen today at ${format(d, "HH:mm")}`;
  if (isYesterday(d)) return `last seen yesterday at ${format(d, "HH:mm")}`;
  return `last seen ${formatDistanceToNowStrict(d, { addSuffix: true })}`;
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return `${h ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

/** Stable avatar colour slot (1–8) for a user/group id. */
export function colorSlot(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return (hash % 8) + 1;
}

const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]!?])/g;

/** Splits text into plain and link segments (rendered safely as React nodes). */
export function linkify(text: string): Array<{ type: "text" | "link"; value: string }> {
  const out: Array<{ type: "text" | "link"; value: string }> = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ type: "text", value: text.slice(last, index) });
    out.push({ type: "link", value: match[0] });
    last = index + match[0].length;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}
