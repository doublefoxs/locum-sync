import { formatInTimeZone } from "date-fns-tz";
import type { Shift } from "../types";

export function shiftAttendanceState(shift: Shift, now: Date = new Date()): string {
  if (shift.status === "no_show") return "No-show";
  if (shift.attendance?.signOutAt || shift.status === "completed") return "Shift complete";
  if (shift.attendance?.signInAt) {
    return shift.attendance.signInLate ? "On duty · arrived late" : "On duty · on time";
  }

  const start = new Date(shift.startAt).getTime();
  const grace = Math.max(0, shift.graceMinutes ?? 15) * 60_000;
  if (now.getTime() < start) return "Upcoming";
  if (now.getTime() <= start + grace) return "Grace period";
  return "Not arrived · overdue";
}

export function canSyncAttendance(shift: Shift): boolean {
  return (
    ["booked", "checked_in"].includes(shift.status) &&
    !shift.attendance?.signOutAt
  );
}

/**
 * True once the shift's calendar day has arrived in the hospital's timezone.
 * Doctors cannot sync attendance for a shift that is still in the future.
 */
export function isShiftDayReached(
  shift: Pick<Shift, "slotDate" | "timezone">,
  now: Date = new Date(),
): boolean {
  const today = formatInTimeZone(now, shift.timezone, "yyyy-MM-dd");
  return shift.slotDate <= today;
}

/** Pending shift that can be synced right now (not signed out, day reached). */
export function canSyncAttendanceNow(shift: Shift, now: Date = new Date()): boolean {
  return canSyncAttendance(shift) && isShiftDayReached(shift, now);
}

export function attendanceTone(
  state: string,
): "filled" | "open" | "muted" | "danger" | "blue" | "admin" {
  if (state === "Shift complete") return "filled";
  if (state.startsWith("On duty")) return "blue";
  if (state === "Grace period") return "open";
  if (state === "Not arrived · overdue" || state === "No-show") return "danger";
  return "muted";
}

export function localDateTimeInput(date: Date = new Date()): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

export function dateTimeToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** True when a picked local date-time is later than `now` (defaults to now). */
export function isFutureDateTime(value: string, now: Date = new Date()): boolean {
  const iso = dateTimeToIso(value);
  if (!iso) return false;
  return new Date(iso).getTime() > now.getTime();
}

/**
 * The desk QR now encodes a link to the sync page (so a phone camera can open
 * it directly), but older codes contain the bare token. Accept both.
 */
export function extractQrToken(raw: string): string {
  const text = raw.trim();
  if (!text) return text;
  try {
    const url = new URL(text);
    const fromQuery = url.searchParams.get("qr") ?? url.searchParams.get("token");
    if (fromQuery) return fromQuery.trim();
  } catch {
    // Not a URL: the scanned text is the token itself.
  }
  return text;
}

export function clockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
