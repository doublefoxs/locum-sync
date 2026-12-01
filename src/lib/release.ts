/**
 * The self-release window for doctors.
 *
 * A doctor may release their own shift only strictly more than this many hours
 * before it starts. On or inside the boundary only a roster admin may change
 * the booking, and the roster admins are emailed that the seat needs cover.
 *
 * Shared by the board UI (to explain the rule before the tap) and by the API
 * (to enforce it), so the two can never disagree.
 */
export const RELEASE_NOTICE_HOURS = 48;

const HOUR_MS = 60 * 60 * 1000;

export type ReleaseWindow = {
  /** True when the doctor may release this shift themselves right now. */
  allowed: boolean;
  /** Milliseconds until the window closes (0 or less once it has). */
  msUntilCloses: number;
  /** Reason to show when `allowed` is false. */
  reason: string | null;
};

const REASON = `You can release this shift yourself until ${RELEASE_NOTICE_HOURS} hours before it starts. After that, please speak with a roster admin.`;

export function releaseWindow(
  startAt: string | Date,
  now: number = Date.now(),
): ReleaseWindow {
  const startsAt = new Date(startAt).getTime();
  const msUntilCloses = startsAt - RELEASE_NOTICE_HOURS * HOUR_MS - now;
  const allowed = Number.isFinite(startsAt) && msUntilCloses > 0;
  return {
    allowed,
    msUntilCloses: Number.isFinite(msUntilCloses) ? msUntilCloses : 0,
    reason: allowed ? null : REASON,
  };
}
