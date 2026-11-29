import { Clock3, Coins, Users, Zap } from "lucide-react";
import { longDateLabel, naira, timeOnly } from "../lib/format";
import { tokens } from "../lib/tokens";
import type { BoardSlot, BoardUnit } from "../types";
import { Banner, Button, Modal } from "./ui";

export function ClaimModal({
  slot,
  unit,
  rosterName,
  timezone,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  slot: BoardSlot;
  unit: BoardUnit;
  rosterName: string;
  timezone: string;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal
      open
      onClose={onClose}
      title="Claim this shift"
      subtitle={`${rosterName} · ${unit.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Not now</Button>
          <Button variant="primary" loading={busy} onClick={onConfirm}>Confirm claim</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error ? <Banner tone="error">{error}</Banner> : null}
        <div className="rounded-xl px-3 py-3" style={{ background: tokens.primaryTint }}>
          <div className="text-sm font-bold" style={{ color: tokens.primary }}>
            {longDateLabel(slot.slotDate)}
          </div>
          <div className="mt-1 text-xs" style={{ color: tokens.muted }}>
            {timeOnly(slot.startAt, timezone)} to {timeOnly(slot.endAt, timezone)}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center gap-2 rounded-xl px-3 py-2.5" style={{ background: tokens.bg }}>
            <Coins size={15} style={{ color: tokens.primary }} />
            <div>
              <div className="text-[10px]" style={{ color: tokens.muted }}>Pay</div>
              <div className="text-sm font-bold" style={{ color: tokens.ink }}>{naira(slot.payNgn)}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl px-3 py-2.5" style={{ background: tokens.bg }}>
            <Users size={15} style={{ color: tokens.primary }} />
            <div>
              <div className="text-[10px]" style={{ color: tokens.muted }}>Seats taken</div>
              <div className="text-sm font-bold" style={{ color: tokens.ink }}>{slot.taken} of {slot.capacity}</div>
            </div>
          </div>
        </div>
        {slot.visibility === "targeted" ? (
          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: tokens.amberInk }}>
            <Zap size={13} color={tokens.amberInk} fill={tokens.amber} /> This shift was shared directly with you.
          </div>
        ) : null}
        <div className="flex items-start gap-2 text-xs" style={{ color: tokens.muted }}>
          <Clock3 size={14} className="mt-0.5 shrink-0" />
          Claims are tracked in the audit log. If the time or pay changes, you will be asked to reconfirm.
        </div>
      </div>
    </Modal>
  );
}
