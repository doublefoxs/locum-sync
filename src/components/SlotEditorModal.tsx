import { useEffect, useState } from "react";
import { AlertTriangle, Zap } from "lucide-react";
import { api, ApiError } from "../lib/api";
import {
  durationLabel,
  longDateLabel,
  naira,
  timeInput,
} from "../lib/format";
import { tokens } from "../lib/tokens";
import type { BoardClaimant, BoardSlot, BoardUnit } from "../types";
import { Banner, Button, Field, Modal, Pill, Select, TextInput } from "./ui";

type Member = { staffId: string; fullName: string };

const RELEASABLE_STATUSES = new Set([
  "booked",
  "pending_reconfirmation",
  "checked_in",
]);

export function SlotEditorModal({
  open,
  mode,
  unit,
  date,
  slot,
  timezone,
  members,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: "create" | "edit";
  unit: BoardUnit;
  date: string;
  slot: BoardSlot | null;
  timezone: string;
  members: Member[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const [startTime, setStartTime] = useState(unit.defaultStart);
  const [duration, setDuration] = useState(unit.defaultDurationMinutes);
  const [pay, setPay] = useState(unit.defaultPayNgn);
  const [capacity, setCapacity] = useState(1);
  const [visibility, setVisibility] = useState<"broadcast" | "targeted">("broadcast");
  const [targetStaffId, setTargetStaffId] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [releasingId, setReleasingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStartTime(
      slot ? timeInput(slot.startAt, timezone) : unit.defaultStart,
    );
    setDuration(
      slot
        ? Math.max(
            1,
            Math.round(
              (new Date(slot.endAt).getTime() - new Date(slot.startAt).getTime()) /
                60000,
            ),
          )
        : unit.defaultDurationMinutes,
    );
    setPay(slot ? slot.payNgn : unit.defaultPayNgn);
    setCapacity(slot ? slot.capacity : 1);
    setVisibility(slot?.visibility ?? "broadcast");
    setTargetStaffId(slot?.targetStaffIds?.[0] ?? "");
    setError("");
  }, [open, slot, unit, timezone]);

  const timeChanged =
    slot !== null && timeInput(slot.startAt, timezone) !== startTime;
  const oldDuration = slot
    ? Math.round(
        (new Date(slot.endAt).getTime() - new Date(slot.startAt).getTime()) / 60000,
      )
    : 0;
  const durationChanged = slot !== null && oldDuration !== duration;
  const payChanged = slot !== null && slot.payNgn !== pay;
  const willReconfirm =
    mode === "edit" &&
    Boolean(slot && slot.taken > 0) &&
    (timeChanged || durationChanged || payChanged);

  const save = async () => {
    setError("");
    setSaving(true);
    try {
      const body = {
        startTime,
        durationMinutes: duration,
        payNgn: pay,
        capacity,
        visibility,
        targetStaffId: visibility === "targeted" ? targetStaffId || null : null,
      };

      if (mode === "create") {
        await api("/slots", {
          method: "POST",
          body: {
            unitId: unit.id,
            slotDate: date,
            ...body,
          },
        });
      } else if (slot) {
        await api(`/slots/${slot.id}`, { method: "PATCH", body });
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the shift.");
    } finally {
      setSaving(false);
    }
  };

  const release = async (claimant: BoardClaimant) => {
    if (
      !window.confirm(
        `Remove ${claimant.fullName} from this shift? They will be notified.`,
      )
    ) {
      return;
    }
    setError("");
    setReleasingId(claimant.id);
    try {
      await api(`/assignments/${claimant.id}/release`, { method: "POST" });
      await onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not remove the person.");
    } finally {
      setReleasingId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === "create" ? `Add shift \u00B7 ${unit.name}` : `Edit shift \u00B7 ${unit.name}`}
      subtitle={longDateLabel(date)}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={saving}
            onClick={save}
            disabled={visibility === "targeted" && !targetStaffId}
          >
            {mode === "create" ? "Create shift" : "Save shift"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <Banner tone="error">{error}</Banner> : null}
        {willReconfirm ? (
          <Banner tone="warning">
            <span className="flex items-start gap-1.5">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <span>
                {slot?.taken} {slot?.taken === 1 ? "person has" : "people have"} already
                claimed this shift. Changing the time or pay will ask them to reconfirm.
              </span>
            </span>
          </Banner>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Start time" required>
            <TextInput
              type="time"
              value={startTime}
              onChange={(event) => setStartTime(event.target.value)}
            />
          </Field>
          <Field label="Duration (minutes)" hint={durationLabel(duration)} required>
            <TextInput
              type="number"
              min={1}
              max={2880}
              value={duration}
              onChange={(event) => setDuration(Number(event.target.value))}
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Pay (NGN)" hint={pay > 0 ? naira(pay) : "Staff cannot claim until pay is set."} required>
            <TextInput
              type="number"
              min={0}
              step={500}
              value={pay}
              onChange={(event) => setPay(Number(event.target.value))}
            />
          </Field>
          <Field label="Seats" hint={slot ? `${slot.taken} already claimed` : "Each claim takes one seat."} required>
            <TextInput
              type="number"
              min={1}
              max={50}
              value={capacity}
              onChange={(event) => setCapacity(Number(event.target.value))}
            />
          </Field>
        </div>

        {slot?.claimants?.length ? (
          <section
            className="flex flex-col gap-2 rounded-xl p-3"
            style={{ background: tokens.bg, border: `1px solid ${tokens.border}` }}
          >
            <div className="text-xs font-extrabold" style={{ color: tokens.ink }}>
              Assigned staff
            </div>
            {slot.claimants.map((claimant) => (
              <div key={claimant.id} className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="truncate text-xs font-semibold" style={{ color: tokens.ink }}>
                    {claimant.fullName}
                  </span>
                  <Pill
                    tone={
                      claimant.status === "pending_reconfirmation"
                        ? "open"
                        : claimant.status === "booked"
                          ? "filled"
                          : "muted"
                    }
                  >
                    {claimant.status.replaceAll("_", " ")}
                  </Pill>
                </div>
                {RELEASABLE_STATUSES.has(claimant.status) ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={releasingId === claimant.id}
                    disabled={saving || releasingId !== null}
                    style={{ color: tokens.danger }}
                    onClick={() => void release(claimant)}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
            ))}
            <div className="text-[10px]" style={{ color: tokens.muted }}>
              Removing someone frees their seat and notifies them.
            </div>
          </section>
        ) : null}

        <Field
          label="Who can see it"
          hint="Targeted shifts are invisible to everyone else."
        >
          <Select
            value={visibility}
            onChange={(event) => {
              const next = event.target.value as "broadcast" | "targeted";
              setVisibility(next);
              if (next === "broadcast") setTargetStaffId("");
            }}
          >
            <option value="broadcast">Whole eligible roster</option>
            <option value="targeted">One person only</option>
          </Select>
        </Field>

        {visibility === "targeted" ? (
          <Field label="Share only with" required>
            <Select
              value={targetStaffId}
              onChange={(event) => setTargetStaffId(event.target.value)}
            >
              <option value="">Choose a person</option>
              {members.map((member) => (
                <option key={member.staffId} value={member.staffId}>
                  {member.fullName}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        {visibility === "targeted" ? (
          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: tokens.amberInk }}>
            <Zap size={13} color={tokens.amberInk} fill={tokens.amber} />
            This shift will show as an urgent share for that person.
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
