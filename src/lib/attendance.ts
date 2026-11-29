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

export function clockTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
