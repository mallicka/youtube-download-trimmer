export function formatTimecode(seconds: number, includeMs = true): string {
  const ms = Number.isFinite(seconds) ? Math.round(Math.max(0, seconds) * 1000) : 0;
  const hrs = Math.floor(ms / 3600000);
  const mins = Math.floor(ms / 60000) % 60;
  const secs = Math.floor(ms / 1000) % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  const base = hrs > 0 ? `${String(hrs).padStart(2, "0")}:${mm}:${ss}` : `${mm}:${ss}`;
  return includeMs ? `${base}.${String(ms % 1000).padStart(3, "0")}` : base;
}

export function parseTimecode(input: string): number | null {
  const clean = input.trim();
  if (!/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(clean)) return null;
  const parts = clean.split(":").map(Number);
  if (parts.slice(1).some((n) => n >= 60)) return null;
  const total = parts.reduce((sum, n) => sum * 60 + n, 0);
  return Number.isFinite(total) ? total : null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
