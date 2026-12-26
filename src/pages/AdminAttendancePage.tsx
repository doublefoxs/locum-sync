import { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardCheck, RefreshCw } from "lucide-react";
import {
  Banner,
  Button,
  EmptyState,
  Field,
  Modal,
  Pill,
  Select,
  Spinner,
  TextInput,
  Textarea,
} from "../components/ui";
import { useSession } from "../context/SessionContext";
import { api, ApiError } from "../lib/api";
import {
  attendanceTone,
  clockTime,
  dateTimeToIso,
  isFutureDateTime,
  localDateTimeInput,
} from "../lib/attendance";
import { longDateLabel } from "../lib/format";
import {
  dateKey,
  monthRange,
  presetRange,
  type DatePreset,
} from "../lib/financeReview";
import { tokens } from "../lib/tokens";
import type {
  RosterAttendanceItem,
  RosterAttendanceResponse,
  RosterListResponse,
} from "../types";

type RosterOption = RosterListResponse["rosters"][number];

export function AdminAttendancePage() {
  const { selectedRosterId, selectRoster } = useSession();
  const [rosters, setRosters] = useState<RosterOption[]>([]);
  const [rosterId, setRosterId] = useState("");
  const [datePreset, setDatePreset] = useState<DatePreset>("this_month");
  const [customFrom, setCustomFrom] = useState(() => monthRange(dateKey().slice(0, 7)).from);
  const [customTo, setCustomTo] = useState(() => monthRange(dateKey().slice(0, 7)).to);
  const [data, setData] = useState<RosterAttendanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<RosterAttendanceItem | null>(null);
  const [signIn, setSignIn] = useState("");
  const [signOut, setSignOut] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [approving, setApproving] = useState<string | null>(null);

  const range = useMemo(
    () => presetRange(datePreset, customFrom, customTo),
    [customFrom, customTo, datePreset],
  );

  useEffect(() => {
    const loadRosters = async () => {
      try {
        const response = await api<RosterListResponse>("/rosters");
        const manageable = response.rosters.filter((roster) => roster.canManage);
        const chosen =
          manageable.find((roster) => roster.id === selectedRosterId) ??
          manageable[0] ??
          null;
        setRosters(manageable);
        setRosterId(chosen?.id ?? "");
        if (chosen && chosen.id !== selectedRosterId) selectRoster(chosen.id);
        if (!chosen) setLoading(false);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not load rosters.");
        setLoading(false);
      }
    };
    void loadRosters();
  }, [selectedRosterId, selectRoster]);

  const load = useCallback(async () => {
    if (!rosterId || range.from > range.to) {
      if (range.from > range.to) setError("Choose a valid start and end date.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams(range);
      setData(
        await api<RosterAttendanceResponse>(
          `/rosters/${rosterId}/attendance?${query.toString()}`,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load attendance.");
    } finally {
      setLoading(false);
    }
  }, [range, rosterId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const openEditor = (item: RosterAttendanceItem) => {
    setEditing(item);
    setSignIn(item.signInAt ? localDateTimeInput(new Date(item.signInAt)) : "");
    setSignOut(item.signOutAt ? localDateTimeInput(new Date(item.signOutAt)) : "");
    setNote(item.manualReason ?? "");
    setError("");
  };

  const approve = async (item: RosterAttendanceItem) => {
    setApproving(item.assignmentId);
    setError("");
    try {
      await api(`/attendance/${item.assignmentId}/approve`, { method: "POST" });
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not approve the manual entry.",
      );
    } finally {
      setApproving(null);
    }
  };

  const save = async () => {
    if (!editing) return;
    const signInAt = dateTimeToIso(signIn);
    const signOutAt = dateTimeToIso(signOut);
    if (!signInAt && !signOutAt) {
      setError("Enter a sign-in or sign-out time.");
      return;
    }
    if (isFutureDateTime(signOut)) {
      setError("Sign-out time cannot be in the future. The latest allowed time is now.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await api("/attendance/manual", {
        method: "POST",
        body: {
          source: "admin",
          assignmentId: editing.assignmentId,
          signInAt,
          signOutAt,
          note: note.trim() || null,
        },
      });
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save attendance.");
    } finally {
      setSaving(false);
    }
  };

  const changePreset = (next: DatePreset) => {
    if (next === "custom") {
      setCustomFrom(range.from);
      setCustomTo(range.to);
    }
    setDatePreset(next);
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold" style={{ color: tokens.ink }}>
            Attendance
          </h1>
          <p className="text-xs" style={{ color: tokens.muted }}>
            Claimed shifts, sign-in times and manual-entry flags for the selected range.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Roster">
            <Select
              value={rosterId}
              onChange={(event) => {
                setRosterId(event.target.value);
                selectRoster(event.target.value);
              }}
            >
              {rosters.map((roster) => (
                <option key={roster.id} value={roster.id}>
                  {roster.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date range">
            <Select value={datePreset} onChange={(event) => changePreset(event.target.value as DatePreset)}>
              <option value="this_month">This month</option>
              <option value="last_7_days">Last 7 days</option>
              <option value="last_month">Last 1 month</option>
              <option value="custom">Custom</option>
            </Select>
          </Field>
          {datePreset === "custom" ? (
            <>
              <Field label="From">
                <TextInput
                  type="date"
                  value={customFrom}
                  max={customTo}
                  onChange={(event) => setCustomFrom(event.target.value)}
                />
              </Field>
              <Field label="To">
                <TextInput
                  type="date"
                  value={customTo}
                  min={customFrom}
                  onChange={(event) => setCustomTo(event.target.value)}
                />
              </Field>
            </>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            icon={<RefreshCw size={14} />}
            onClick={() => void load()}
          >
            Refresh
          </Button>
        </div>
      </div>

      <div className="mb-3 text-xs" style={{ color: tokens.muted }}>
        {longDateLabel(range.from)} – {longDateLabel(range.to)}
      </div>

      {error ? (
        <div className="mb-3">
          <Banner tone="error">{error}</Banner>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <Spinner label="Loading attendance" />
        </div>
      ) : !rosterId ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <EmptyState
            icon={<ClipboardCheck size={20} />}
            title="No manageable rosters"
            body="You need roster admin access to view attendance."
          />
        </div>
      ) : data?.items.length === 0 ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <EmptyState
            icon={<ClipboardCheck size={20} />}
            title="No shifts in this date range"
            body="Pick another range or check the roster board."
          />
        </div>
      ) : (
        <div
          className="overflow-hidden rounded-2xl shadow-sm"
          style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead style={{ background: tokens.bg, color: tokens.muted }}>
                <tr>
                  <th className="px-4 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Staff</th>
                  <th className="px-4 py-3 font-semibold">Shift</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Sign in</th>
                  <th className="px-4 py-3 font-semibold">Sign out</th>
                  <th className="px-4 py-3 font-semibold">Notes</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody style={{ color: tokens.ink }}>
                {data?.items.map((item) => (
                  <tr key={item.assignmentId} style={{ borderTop: `1px solid ${tokens.border}` }}>
                    <td className="px-4 py-3">
                      <div className="font-semibold">{longDateLabel(item.slotDate)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold">{item.staffName}</div>
                      <div className="text-[11px]" style={{ color: tokens.muted }}>
                        {item.rosterName}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div>{item.unitName}</div>
                      <div className="text-[11px]" style={{ color: tokens.muted }}>
                        {clockTime(item.startTime)}–{clockTime(item.endTime)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <Pill tone={attendanceTone(item.state)}>{item.state}</Pill>
                    </td>
                    <td className="px-4 py-3">
                      {item.signInAt ? clockTime(item.signInAt) : "—"}
                      {item.signInLate ? (
                        <div className="text-[11px]" style={{ color: tokens.danger }}>
                          late
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">{item.signOutAt ? clockTime(item.signOutAt) : "—"}</td>
                    <td className="px-4 py-3">
                      {item.flagged ? (
                        <div className="flex flex-col gap-0.5 text-[11px]">
                          <div style={{ color: tokens.amberInk }}>
                            Manual
                            {item.manualEnteredByName
                              ? ` · ${item.manualEnteredByName}`
                              : item.manualEnteredDeviceName
                                ? ` · ${item.manualEnteredDeviceName}`
                                : ""}
                          </div>
                          {item.manualReason ? (
                            <div style={{ color: tokens.muted }}>
                              Reason: {item.manualReason}
                            </div>
                          ) : null}
                          {item.manualApprovedAt ? (
                            <div style={{ color: tokens.muted }}>
                              Approved
                              {item.manualApprovedByName
                                ? ` by ${item.manualApprovedByName}`
                                : ""}
                            </div>
                          ) : (
                            <div className="font-semibold" style={{ color: tokens.danger }}>
                              Awaiting approval
                            </div>
                          )}
                        </div>
                      ) : (
                        <span style={{ color: tokens.muted }}>—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-col items-end gap-1.5">
                        {item.flagged && !item.manualApprovedAt ? (
                          <Button
                            size="sm"
                            variant="primary"
                            loading={approving === item.assignmentId}
                            onClick={() => void approve(item)}
                          >
                            Approve
                          </Button>
                        ) : null}
                        <Button size="sm" variant="secondary" onClick={() => openEditor(item)}>
                          Edit times
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-3 text-[11px]" style={{ color: tokens.muted }}>
            Showing {longDateLabel(range.from)} – {longDateLabel(range.to)}. Manual entries need
            admin approval before finance can confirm them.
          </div>
        </div>
      )}

      <Modal
        open={Boolean(editing)}
        title="Edit attendance times"
        subtitle={editing ? `${editing.staffName} · ${editing.unitName}` : undefined}
        onClose={() => setEditing(null)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={saving} onClick={() => void save()}>
              Save times
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Sign-in time">
            <TextInput
              type="datetime-local"
              value={signIn}
              onChange={(event) => setSignIn(event.target.value)}
            />
          </Field>
          <Field label="Sign-out time" hint="Cannot be in the future.">
            <TextInput
              type="datetime-local"
              value={signOut}
              max={localDateTimeInput()}
              onChange={(event) => setSignOut(event.target.value)}
            />
          </Field>
          <Field label="Note" hint="Optional. This edit will be flagged for finance.">
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Why are you correcting these times?"
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
