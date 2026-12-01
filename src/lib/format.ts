import { format } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

export function naira(value: number): string {
  return `\u20A6${Math.max(0, value).toLocaleString("en-NG")}`;
}

const HONORIFICS = new Set([
  "dr",
  "dr.",
  "mr",
  "mr.",
  "mrs",
  "mrs.",
  "ms",
  "ms.",
  "miss",
  "prof",
  "prof.",
  "professor",
]);

/**
 * Short label for a person on a narrow board cell: their first name, keeping a
 * leading honorific so it reads "Dr. Amina" instead of the useless "Dr.".
 */
export function shortName(fullName: string | null | undefined): string {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const first = parts[0];
  if (!HONORIFICS.has(first.toLowerCase())) return first;
  const given = parts[1];
  if (!given) return first;
  const title = first.endsWith(".")
    ? first
    : `${first.charAt(0).toUpperCase()}${first.slice(1).toLowerCase()}.`;
  // Titles are normalised; the given name only gets its first letter fixed up
  // so "dr amina" reads "Dr. Amina".
  const head = given.charAt(0).toUpperCase() + given.slice(1);
  return `${title} ${head}`;
}

export function monthLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number);
  return format(new Date(year, monthNumber - 1, 1), "MMMM yyyy");
}

export function monthKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const next = new Date(year, monthNumber - 1 + delta, 1);
  return monthKey(next);
}

export function isDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function dateLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return format(new Date(year, month - 1, day), "EEE d");
}

export function longDateLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return format(new Date(year, month - 1, day), "EEE d MMM yyyy");
}

export function timeRange(
  startIso: string,
  endIso: string,
  timezone: string,
): string {
  const start = formatInTimeZone(new Date(startIso), timezone, "h:mm a");
  const end = formatInTimeZone(new Date(endIso), timezone, "h:mm a");
  return `${start} \u2013 ${end}`;
}

export function timeOnly(iso: string, timezone: string): string {
  return formatInTimeZone(new Date(iso), timezone, "h:mm a");
}

export function timeInput(iso: string, timezone: string): string {
  return formatInTimeZone(new Date(iso), timezone, "HH:mm");
}

export function dateTimeLabel(iso: string, timezone: string): string {
  return formatInTimeZone(new Date(iso), timezone, "EEE d MMM, h:mm a");
}

export function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

export function initials(name: string): string {
  // Skip honorifics so "Dr. Amina Yusuf" reads AY, not DA.
  const parts = name
    .split(/\s+/)
    .filter((part) => part.length > 0 && !HONORIFICS.has(part.toLowerCase()));
  if (parts.length === 0) return name.trim().charAt(0).toUpperCase();
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  const diff = Date.now() - then;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return format(new Date(iso), "d MMM");
}
