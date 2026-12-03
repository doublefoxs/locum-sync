import { useEffect, useState } from "react";
import { AlertTriangle, Copy, Mail, Pencil, UserPlus, Zap } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { PROFESSIONS } from "../lib/constants";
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
  const [doctorForm, setDoctorForm] = useState<{
    assignmentId: string | null;
    fullName: string;
    email: string;
    phone: string;
    professionCode: string;
    professionOther: string;
  } | null>(null);
  const [doctorBusy, setDoctorBusy] = useState(false);
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState("");
  const [inviteNotice, setInviteNotice] = useState("");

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

  useEffect(() => {
    if (!open) return;
    setDoctorForm(null);
    setInviteLink("");
    setInviteNotice("");
  }, [open, slot?.id]);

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

  const openDoctorForm = (claimant?: BoardClaimant) => {
    setError("");
    setInviteLink("");
    setInviteNotice("");
    setDoctorForm({
      assignmentId: claimant?.id ?? null,
      fullName: claimant?.fullName ?? "",
      email: claimant?.email ?? "",
      phone: claimant?.phone ?? "",
      professionCode: claimant?.professionCode ?? "",
      professionOther: claimant?.professionOther ?? "",
    });
  };

  const saveDoctor = async () => {
    if (!doctorForm || !slot) return;
    setError("");
    setDoctorBusy(true);
    try {
      const body = {
        fullName: doctorForm.fullName.trim(),
        email: doctorForm.email.trim() || null,
        phone: doctorForm.phone.trim() || null,
        professionCode: doctorForm.professionCode || null,
        professionOther:
          doctorForm.professionCode === "other"
            ? doctorForm.professionOther.trim() || null
            : null,
      };
      if (doctorForm.assignmentId) {
        await api(`/assignments/${doctorForm.assignmentId}/doctor`, {
          method: "PATCH",
          body,
        });
      } else {
        await api(`/slots/${slot.id}/off-roster`, {
          method: "POST",
          body,
        });
      }
      setDoctorForm(null);
      await onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the doctor.");
    } finally {
      setDoctorBusy(false);
    }
  };

  const sendInvite = async (claimant: BoardClaimant) => {
    setError("");
    setInvitingId(claimant.id);
    setInviteLink("");
    setInviteNotice("");
    try {
      const result = await api<{ path: string; emailed: boolean }>(
        `/assignments/${claimant.id}/invite`,
        { method: "POST" },
      );
      setInviteLink(`${window.location.origin}${result.path}`);
      setInviteNotice(
        result.emailed
          ? "Invite email sent. You can also copy the link below."
          : "Invite link ready. Copy it and send it to the doctor.",
      );
      await onSaved();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not create the invite.",
      );
    } finally {
      setInvitingId(null);
    }
  };

  const copyInvite = async () => {
    if (!inviteLink) return;
    try {
      await navigator.clipboard.writeText(inviteLink);
      setInviteNotice("Invite link copied.");
    } catch {
      setInviteNotice("Copy the link below.");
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
              <div key={claimant.id} className="flex flex-wrap items-center justify-between gap-2">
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
                  {claimant.isPlaceholder ? (
                    <Pill tone="open">Not registered</Pill>
                  ) : null}
                  {claimant.isPlaceholder && claimant.invitePending ? (
                    <Pill tone="blue">Invite pending</Pill>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {claimant.isPlaceholder ? (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Pencil size={12} />}
                        disabled={saving || doctorBusy || invitingId !== null}
                        onClick={() => openDoctorForm(claimant)}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Mail size={12} />}
                        loading={invitingId === claimant.id}
                        disabled={saving || doctorBusy || releasingId !== null}
                        onClick={() => void sendInvite(claimant)}
                      >
                        {claimant.invitePending ? "Resend invite" : "Send invite"}
                      </Button>
                    </>
                  ) : null}
                  {RELEASABLE_STATUSES.has(claimant.status) ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={releasingId === claimant.id}
                      disabled={saving || releasingId !== null || doctorBusy}
                      style={{ color: tokens.danger }}
                      onClick={() => void release(claimant)}
                    >
                      Remove
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
            <div className="text-[10px]" style={{ color: tokens.muted }}>
              Removing someone frees their seat and notifies them. Doctors marked
              “Not registered” were recorded by an admin and have no account yet.
            </div>
          </section>
        ) : null}

        {mode === "edit" && slot ? (
          <section
            className="flex flex-col gap-2 rounded-xl p-3"
            style={{ background: tokens.bg, border: `1px solid ${tokens.border}` }}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold" style={{ color: tokens.ink }}>
                  Doctor not registered?
                </div>
                <div className="text-[10px]" style={{ color: tokens.muted }}>
                  Record a doctor who worked this shift but has no Locum Sync
                  account. You can invite them to create a profile later.
                </div>
              </div>
              {!doctorForm ? (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<UserPlus size={13} />}
                  disabled={
                    doctorBusy ||
                    invitingId !== null ||
                    slot.taken >= slot.capacity
                  }
                  onClick={() => openDoctorForm()}
                >
                  Add doctor
                </Button>
              ) : null}
            </div>

            {!doctorForm && slot.taken >= slot.capacity ? (
              <div className="text-[10px]" style={{ color: tokens.amberInk }}>
                This shift is full. Add a seat before recording another doctor.
              </div>
            ) : null}

            {doctorForm ? (
              <div className="flex flex-col gap-2">
                <Field label="Full name" required>
                  <TextInput
                    value={doctorForm.fullName}
                    onChange={(event) =>
                      setDoctorForm((current) =>
                        current
                          ? { ...current, fullName: event.target.value }
                          : current,
                      )
                    }
                    placeholder="Dr. Amina Yusuf"
                  />
                </Field>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Email" hint="Used for the invite link.">
                    <TextInput
                      type="email"
                      value={doctorForm.email}
                      onChange={(event) =>
                        setDoctorForm((current) =>
                          current
                            ? { ...current, email: event.target.value }
                            : current,
                        )
                      }
                      placeholder="doctor@example.com"
                    />
                  </Field>
                  <Field label="Phone">
                    <TextInput
                      type="tel"
                      value={doctorForm.phone}
                      onChange={(event) =>
                        setDoctorForm((current) =>
                          current
                            ? { ...current, phone: event.target.value }
                            : current,
                        )
                      }
                      placeholder="08012345678"
                    />
                  </Field>
                </div>
                <Field label="Profession" hint="The doctor can confirm this later.">
                  <Select
                    value={doctorForm.professionCode}
                    onChange={(event) =>
                      setDoctorForm((current) =>
                        current
                          ? {
                              ...current,
                              professionCode: event.target.value,
                            }
                          : current,
                      )
                    }
                  >
                    <option value="">Not sure yet</option>
                    {PROFESSIONS.map((profession) => (
                      <option key={profession.code} value={profession.code}>
                        {profession.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                {doctorForm.professionCode === "other" ? (
                  <Field label="Profession (other)" required>
                    <TextInput
                      value={doctorForm.professionOther}
                      onChange={(event) =>
                        setDoctorForm((current) =>
                          current
                            ? {
                                ...current,
                                professionOther: event.target.value,
                              }
                            : current,
                        )
                      }
                      placeholder="e.g. Anaesthetist"
                    />
                  </Field>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    loading={doctorBusy}
                    disabled={!doctorForm.fullName.trim()}
                    onClick={() => void saveDoctor()}
                  >
                    {doctorForm.assignmentId ? "Save details" : "Add to shift"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={doctorBusy}
                    onClick={() => setDoctorForm(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}

            {inviteNotice ? <Banner tone="success">{inviteNotice}</Banner> : null}
            {inviteLink ? (
              <div
                className="flex flex-wrap items-center gap-2 rounded-lg p-2"
                style={{
                  background: tokens.surface,
                  border: `1px solid ${tokens.border}`,
                }}
              >
                <code className="min-w-0 flex-1 truncate text-[10px]" style={{ color: tokens.ink }}>
                  {inviteLink}
                </code>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<Copy size={12} />}
                  onClick={() => void copyInvite()}
                >
                  Copy
                </Button>
              </div>
            ) : null}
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
