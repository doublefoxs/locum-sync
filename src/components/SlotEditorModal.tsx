import { useEffect, useState } from "react";
import { AlertTriangle, Copy, Mail, Pencil, Trash2, UserPlus, Zap } from "lucide-react";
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
  onRemove,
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
  onRemove?: () => void;
}) {
  const [startTime, setStartTime] = useState(unit.defaultStart);
  const [duration, setDuration] = useState(unit.defaultDurationMinutes);
  const [pay, setPay] = useState(unit.defaultPayNgn);
  const [capacity, setCapacity] = useState(1);
  const [visibility, setVisibility] = useState<"broadcast" | "targeted">("broadcast");
  const [targetStaffIds, setTargetStaffIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<"draft" | "publish" | "save" | null>(null);
  const busy = saving !== null;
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
    setTargetStaffIds(slot?.targetStaffIds ?? []);
    setError("");
  }, [open, slot, unit, timezone]);

  useEffect(() => {
    if (!open) return;
    setDoctorForm(null);
    setInviteLink("");
    setInviteNotice("");
  }, [open, slot?.id]);

  const removeShift = () => {
    if (!onRemove) return;
    onRemove();
  };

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

  const isCreate = mode === "create";
  const isEditDraft = mode === "edit" && Boolean(slot?.isDraft);
  const isLiveEdit = mode === "edit" && Boolean(slot) && !slot?.isDraft;
  // For create and draft-edit the audience applies only when the admin
  // publishes now; "Save draft" / "Add as draft" ignores it.
  const needsTargets = visibility === "targeted" && targetStaffIds.length === 0;
  const publishLabel =
    visibility === "targeted" && targetStaffIds.length > 0
      ? `Publish to ${targetStaffIds.length} ${
          targetStaffIds.length === 1 ? "doctor" : "doctors"
        }`
      : "Publish now";

  const toggleTarget = (staffId: string) => {
    setTargetStaffIds((current) =>
      current.includes(staffId)
        ? current.filter((id) => id !== staffId)
        : [...current, staffId],
    );
  };

  const save = async (action: "draft" | "publish" | "save") => {
    if (saving) return;
    setError("");
    setSaving(action);
    try {
      const base = {
        startTime,
        durationMinutes: duration,
        payNgn: pay,
        capacity,
      };
      const publishAudience = visibility === "targeted" ? "selected" : "all";
      const publishTargets =
        visibility === "targeted" ? targetStaffIds : undefined;

      if (mode === "create") {
        await api("/slots", {
          method: "POST",
          body:
            action === "publish"
              ? {
                  unitId: unit.id,
                  slotDate: date,
                  ...base,
                  audience: publishAudience,
                  targetStaffIds: publishTargets,
                }
              : {
                  unitId: unit.id,
                  slotDate: date,
                  ...base,
                },
        });
      } else if (slot) {
        if (slot.isDraft) {
          // Saving a draft only updates the shift. Publishing first saves the
          // edits, then makes the draft live for the chosen audience.
          await api(`/slots/${slot.id}`, {
            method: "PATCH",
            body: base,
          });
          if (action === "publish") {
            await api("/slots/publish", {
              method: "POST",
              body: {
                slotIds: [slot.id],
                audience: publishAudience,
                targetStaffIds: publishTargets,
              },
            });
          }
        } else {
          await api(`/slots/${slot.id}`, {
            method: "PATCH",
            body: {
              ...base,
              visibility,
              targetStaffIds: visibility === "targeted" ? targetStaffIds : [],
            },
          });
        }
      }
      await onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the shift.");
    } finally {
      setSaving(null);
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
      title={
        isCreate
          ? `Add shift \u00B7 ${unit.name}`
          : isEditDraft
            ? `Edit draft shift \u00B7 ${unit.name}`
            : `Edit shift \u00B7 ${unit.name}`
      }
      subtitle={longDateLabel(date)}
      footer={
        isCreate ? (
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              loading={saving === "draft"}
              disabled={busy}
              onClick={() => void save("draft")}
            >
              Add as draft
            </Button>
            <Button
              variant="primary"
              icon={<Zap size={14} />}
              loading={saving === "publish"}
              disabled={busy || needsTargets}
              onClick={() => void save("publish")}
            >
              {publishLabel}
            </Button>
          </>
        ) : isEditDraft ? (
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="secondary"
              loading={saving === "draft"}
              disabled={busy}
              onClick={() => void save("draft")}
            >
              Save draft
            </Button>
            <Button
              variant="primary"
              icon={<Zap size={14} />}
              loading={saving === "publish"}
              disabled={busy || needsTargets}
              onClick={() => void save("publish")}
            >
              {publishLabel}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={saving === "save"}
              disabled={busy || needsTargets}
              onClick={() => void save("save")}
            >
              Save shift
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <Banner tone="error">{error}</Banner> : null}
        {isCreate || isEditDraft ? (
          <Banner tone="info">
            <span className="flex items-start gap-1.5">
              <Zap size={15} className="mt-0.5 shrink-0" />
              <span>
                {isCreate
                  ? "Add this shift as a draft (only admins can see it), or publish it right away to everyone — or to selected doctors first for early access."
                  : "This is a draft. Only admins can see it. Publish it now using the options below, or save it as a draft to publish later. You can also remove it below."}
              </span>
            </span>
          </Banner>
        ) : null}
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
                        disabled={busy || doctorBusy || invitingId !== null}
                        onClick={() => openDoctorForm(claimant)}
                      >
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<Mail size={12} />}
                        loading={invitingId === claimant.id}
                        disabled={busy || doctorBusy || releasingId !== null}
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
                      disabled={busy || releasingId !== null || doctorBusy}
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

        {mode === "edit" && slot && !slot.isDraft ? (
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

        {mode === "edit" && slot && slot.taken === 0 && onRemove ? (
          <section
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl p-3"
            style={{ background: tokens.dangerTint, border: `1px solid ${tokens.dangerBorder}` }}
          >
            <div className="min-w-0">
              <div className="text-xs font-extrabold" style={{ color: tokens.danger }}>
                {slot.isDraft ? "Remove this draft" : "Remove this shift"}
              </div>
              <div className="text-[11px] font-medium" style={{ color: tokens.muted }}>
                {slot.isDraft
                  ? "No one has claimed it yet. Removing it deletes the draft from the board."
                  : "No one has claimed it yet."}
              </div>
            </div>
            <Button
              size="sm"
              variant="danger"
              icon={<Trash2 size={13} />}
              onClick={removeShift}
            >
              Remove shift
            </Button>
          </section>
        ) : null}

        <Field
          label={isLiveEdit ? "Who can see it" : "Who can see it when published"}
          hint={
            isLiveEdit
              ? "Open to every eligible doctor, or give selected doctors early access first."
              : "Used when you publish now. Leave it on All eligible doctors to open the shift to everyone, or give selected doctors early access first."
          }
        >
          <Select
            value={visibility}
            onChange={(event) => {
              const next = event.target.value as "broadcast" | "targeted";
              setVisibility(next);
              if (next === "broadcast") setTargetStaffIds([]);
            }}
          >
            <option value="broadcast">All eligible doctors</option>
            <option value="targeted">Selected doctors first (early access)</option>
          </Select>
        </Field>

        {visibility === "targeted" ? (
          <Field label="Early access for" hint="Only these doctors can see and claim it for now." required>
            {members.length === 0 ? (
              <div className="text-[11px] font-medium" style={{ color: tokens.muted }}>
                No active doctors on this roster yet.
              </div>
            ) : (
              <div
                className="flex max-h-52 flex-col gap-1 overflow-y-auto rounded-xl p-2"
                style={{
                  background: tokens.surface,
                  border: `1px solid ${tokens.border}`,
                }}
              >
                {members.map((member) => {
                  const checked = targetStaffIds.includes(member.staffId);
                  return (
                    <label
                      key={member.staffId}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold"
                      style={{
                        color: tokens.ink,
                        background: checked ? tokens.primaryTint : "transparent",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleTarget(member.staffId)}
                        style={{ accentColor: tokens.primary }}
                      />
                      <span className="min-w-0 flex-1 truncate">{member.fullName}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </Field>
        ) : null}

        {visibility === "targeted" ? (
          <div className="flex items-start gap-1.5 text-xs font-semibold" style={{ color: tokens.amberInk }}>
            <Zap size={13} className="mt-0.5 shrink-0" color={tokens.amberInk} fill={tokens.amber} />
            <span>
              {isLiveEdit
                ? targetStaffIds.length > 0
                  ? `Early access: ${targetStaffIds.length} ${targetStaffIds.length === 1 ? "doctor" : "doctors"} can see and claim this shift until you open it to everyone.`
                  : "Choose at least one doctor to give early access."
                : targetStaffIds.length > 0
                  ? `Publishing now: ${targetStaffIds.length} ${targetStaffIds.length === 1 ? "doctor" : "doctors"} will get early access and be notified in the app.`
                  : "Choose at least one doctor to publish to."}
            </span>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
