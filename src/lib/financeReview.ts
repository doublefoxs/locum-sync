import type { FinancePayment } from "../types";

export type TimingTone = "filled" | "open" | "danger" | "muted";

export type PaymentAttendanceSummary = {
  hoursWorked: string | null;
  timing: string;
  timingTone: TimingTone;
  methodLabel: "QR scan" | "Manual" | "Unknown";
};

type AttendanceSource = Pick<
  FinancePayment,
  | "startTime"
  | "endTime"
  | "signInAt"
  | "signOutAt"
  | "signInMethod"
  | "signOutMethod"
  | "graceMinutes"
  | "manualEntry"
>;

export type DatePreset = "this_month" | "last_7_days" | "last_month" | "custom";
export type DateRange = { from: string; to: string };

export function dateKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function presetRange(
  preset: DatePreset,
  customFrom: string,
  customTo: string,
): DateRange {
  const today = dateKey();
  if (preset === "custom") return { from: customFrom, to: customTo };
  if (preset === "last_7_days") return { from: shiftDays(today, -6), to: today };
  if (preset === "last_month") return { from: shiftMonths(today, -1), to: today };
  return monthRange(today.slice(0, 7));
}

export function shiftDays(value: string, days: number): string {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return dateKey(date);
}

export function shiftMonths(value: string, months: number): string {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(originalDay, lastDay));
  return dateKey(date);
}

export function monthRange(value: string): { from: string; to: string } {
  const [year, month] = value.split("-").map(Number);
  return {
    from: `${value}-01`,
    to: dateKey(new Date(Date.UTC(year, month, 0))),
  };
}

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function accountNameMismatch(
  staffName: string,
  accountName: string | null,
): boolean {
  if (!accountName) return false;
  const staff = normalizeName(staffName);
  const account = normalizeName(accountName);
  if (!staff || !account || staff === account) return false;
  return !staff.includes(account) && !account.includes(staff);
}

export function paymentAttendanceSummary(
  payment: AttendanceSource,
): PaymentAttendanceSummary {
  const methodLabel = payment.manualEntry
    ? "Manual"
    : payment.signInMethod === "qr" || payment.signOutMethod === "qr"
      ? "QR scan"
      : payment.signInMethod || payment.signOutMethod
        ? "QR scan"
        : "Unknown";

  if (!payment.signInAt || !payment.signOutAt) {
    return {
      hoursWorked: null,
      timing: "No scan",
      timingTone: "muted",
      methodLabel,
    };
  }

  const start = Date.parse(payment.startTime);
  const end = Date.parse(payment.endTime);
  const signIn = Date.parse(payment.signInAt);
  const signOut = Date.parse(payment.signOutAt);
  if ([start, end, signIn, signOut].some((value) => Number.isNaN(value))) {
    return {
      hoursWorked: null,
      timing: "No scan",
      timingTone: "muted",
      methodLabel,
    };
  }

  const minutesWorked = Math.max(0, Math.round((signOut - signIn) / 60_000));
  const hours =
    minutesWorked >= 60
      ? `${Math.floor(minutesWorked / 60)}h ${minutesWorked % 60}m`
      : `${minutesWorked}m`;
  const graceMs = Math.max(0, payment.graceMinutes || 0) * 60_000;

  if (signIn > start + graceMs) {
    const lateMinutes = Math.max(0, Math.round((signIn - start) / 60_000));
    return {
      hoursWorked: hours,
      timing: `Late (${lateMinutes} min)`,
      timingTone: "danger",
      methodLabel,
    };
  }

  if (signOut < end) {
    return {
      hoursWorked: hours,
      timing: "Left early",
      timingTone: "danger",
      methodLabel,
    };
  }

  return {
    hoursWorked: hours,
    timing: "On time",
    timingTone: "filled",
    methodLabel,
  };
}
