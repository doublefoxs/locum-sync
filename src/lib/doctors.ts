/** Statuses that still hold (or held) a seat on the board. */
export const LIVE_SHIFT_STATUSES = [
  "booked",
  "pending_reconfirmation",
  "checked_in",
  "completed",
  "no_show",
] as const;

export type LiveShiftStatus = (typeof LIVE_SHIFT_STATUSES)[number];

export type DoctorShiftLike = {
  status: string;
  payNgn: number;
  startAt: string;
};

export function isLiveShiftStatus(status: string): boolean {
  return (LIVE_SHIFT_STATUSES as readonly string[]).includes(status);
}

/**
 * Count only shifts that were actually held. Released and cancelled rows are
 * history, not work, so they never inflate a doctor's total.
 */
export function summarizeDoctorShifts(shifts: DoctorShiftLike[]): {
  shiftCount: number;
  completedCount: number;
  totalPayNgn: number;
  lastShiftAt: string | null;
} {
  let shiftCount = 0;
  let completedCount = 0;
  let totalPayNgn = 0;
  let lastShiftAt: string | null = null;

  for (const shift of shifts) {
    if (!isLiveShiftStatus(shift.status)) continue;
    shiftCount += 1;
    if (shift.status === "completed") completedCount += 1;
    if (shift.status !== "no_show") totalPayNgn += shift.payNgn;

    if (
      lastShiftAt === null ||
      new Date(shift.startAt).getTime() > new Date(lastShiftAt).getTime()
    ) {
      lastShiftAt = shift.startAt;
    }
  }

  return { shiftCount, completedCount, totalPayNgn, lastShiftAt };
}

/** Match a doctor by name or email. An empty query matches everyone. */
export function doctorMatchesQuery(
  doctor: { fullName: string; email?: string | null },
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return (
    doctor.fullName.toLowerCase().includes(needle) ||
    (doctor.email ?? "").toLowerCase().includes(needle)
  );
}

export type DoctorInviteState = "open" | "accepted" | "expired" | "missing";

/**
 * Decide whether an off-roster invite can still be used. `acceptedAt` wins over
 * expiry so a reused link says "already used" instead of looking expired.
 */
export function doctorInviteState(
  invite: {
    token: string | null;
    acceptedAt: string | null;
    expiresAt: string | null;
  },
  now = Date.now(),
): DoctorInviteState {
  if (!invite.token) return "missing";
  if (invite.acceptedAt) return "accepted";
  if (invite.expiresAt && new Date(invite.expiresAt).getTime() <= now) {
    return "expired";
  }
  return "open";
}
