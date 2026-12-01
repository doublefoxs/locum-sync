import { useState, type ReactNode } from "react";
import { AlertTriangle, CalendarDays, Clock3, Coins, Users } from "lucide-react";
import { longDateLabel, naira, timeOnly } from "../lib/format";
import { releaseWindow, RELEASE_NOTICE_HOURS } from "../lib/release";
import { tokens } from "../lib/tokens";
import type { BoardSlot, BoardUnit } from "../types";
import { Banner, Button, Modal, Pill } from "./ui";

/**
 * A doctor's own shift. They can inspect it any time, and release it themselves
 * only while more than 48 hours of notice remain — inside that window the modal
 * explains that a roster admin has to make the change.
 */
export function MyShiftModal({
  slot,
  unit,
  rosterName,
  myStaffId,
  timezone,
  busy,
  error,
  onRelease,
  onClose,
}: {
  slot: BoardSlot;
  unit: BoardUnit;
  rosterName: string;
  myStaffId: string;
  timezone: string;
  busy: boolean;
  error: string;
  onRelease: () => void;
  onClose: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const window = releaseWindow(slot.startAt);
  const pending = slot.myStatus === "pending_reconfirmation";
  const coworkers = (slot.claimants ?? []).filter(
    (claimant) => claimant.staffId !== myStaffId,
  );

  const detail = (icon: ReactNode, label: string, value: string) => (
    <div className="flex items-center gap-2.5 text-sm" style={{ color: tokens.ink }}>
      <span style={{ color: tokens.muted }}>{icon}</span>
      <span className="w-16 shrink-0 text-xs" style={{ color: tokens.muted }}>
        {label}
      </span>
      <span className="font-semibold">{value}</span>
    </div>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title="Your shift"
      subtitle={`${rosterName} · ${unit.name}`}
      footer={
        confirming ? (
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy}>
              Keep it
            </Button>
            <Button variant="primary" loading={busy} onClick={onRelease}>
              Yes, release
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            {window.allowed ? (
              <Button variant="primary" onClick={() => setConfirming(true)}>
                Release this shift
              </Button>
            ) : null}
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <Banner tone="error">{error}</Banner> : null}

        <div className="flex flex-col gap-2.5 rounded-2xl px-4 py-3.5" style={{ background: tokens.bg, border: `1px solid ${tokens.border}` }}>
          {detail(
            <CalendarDays size={15} />,
            "Date",
            longDateLabel(slot.slotDate),
          )}
          {detail(
            <Clock3 size={15} />,
            "Time",
            `${timeOnly(slot.startAt, timezone)} – ${timeOnly(slot.endAt, timezone)}`,
          )}
          {detail(<Coins size={15} />, "Pay", naira(slot.payNgn))}
          <div className="flex items-center gap-2.5 text-sm" style={{ color: tokens.ink }}>
            <span style={{ color: tokens.muted }}>
              <Users size={15} />
            </span>
            <span className="w-16 shrink-0 text-xs" style={{ color: tokens.muted }}>
              Status
            </span>
            <Pill tone={pending ? "open" : "filled"}>
              {pending ? "Needs reconfirming" : "Confirmed"}
            </Pill>
          </div>
        </div>

        {coworkers.length > 0 ? (
          <div className="text-xs" style={{ color: tokens.muted }}>
            Working alongside:{" "}
            <span style={{ color: tokens.ink }}>
              {coworkers.map((person) => person.fullName).join(", ")}
            </span>
          </div>
        ) : null}

        {window.allowed ? (
          <div className="rounded-xl px-3 py-2.5 text-xs" style={{ background: tokens.amberTint, color: tokens.amberInk }}>
            Releasing gives the seat back to the roster and emails your roster
            admins so they can find cover. You can do this yourself until{" "}
            {RELEASE_NOTICE_HOURS} hours before the shift starts.
          </div>
        ) : (
          <div className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-xs" style={{ background: tokens.amberTint, color: tokens.amberInk }}>
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            <span>
              This shift starts within {RELEASE_NOTICE_HOURS} hours, so only a
              roster admin can release it. Please speak with your roster admin.
            </span>
          </div>
        )}

        {confirming ? (
          <div className="rounded-xl px-3 py-2.5 text-xs" style={{ background: tokens.dangerTint, color: tokens.danger }}>
            Release this shift? Your roster admins will be notified that it needs
            filling, and the seat becomes available to other doctors.
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
