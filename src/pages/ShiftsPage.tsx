import { useCallback, useEffect, useState } from "react";
import { CalendarCheck2, Coins } from "lucide-react";
import { Banner, Button, EmptyState, Pill, Spinner } from "../components/ui";
import { useSession } from "../context/SessionContext";
import { api, ApiError } from "../lib/api";
import { longDateLabel, naira, relativeTime, timeOnly } from "../lib/format";
import { tokens } from "../lib/tokens";
import type { Shift, ShiftsResponse } from "../types";

function statusTone(status: string): "filled" | "open" | "muted" | "danger" | "blue" {
  if (status === "booked" || status === "completed") return "filled";
  if (status === "pending_reconfirmation") return "open";
  if (status === "checked_in") return "blue";
  if (status === "cancelled" || status === "no_show") return "danger";
  return "muted";
}

function paymentTone(status: string): "filled" | "open" | "danger" | "blue" {
  if (status === "paid") return "filled";
  if (status === "confirmed") return "blue";
  if (status === "pending") return "open";
  return "danger";
}

function statusLabel(status: string): string {
  if (status === "checked_in") return "Checked in";
  if (status === "completed") return "Complete";
  if (status === "no_show") return "No-show";
  if (status === "pending_reconfirmation") return "Needs reconfirmation";
  return status;
}

export function ShiftsPage() {
  const { refresh } = useSession();
  const [data, setData] = useState<ShiftsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await api<ShiftsResponse>("/me/shifts"));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load your shifts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (shift: Shift, action: "reconfirm" | "decline" | "cancel") => {
    setBusyId(shift.id);
    setError("");
    try {
      await api(`/assignments/${shift.id}/${action}`, { method: "POST" });
      await load();
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update this shift.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold" style={{ color: tokens.ink }}>My shifts</h1>
          <p className="text-xs" style={{ color: tokens.muted }}>
            Your claims, pending reconfirmations and total expected pay.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-xl px-3 py-2.5" style={{ background: tokens.primaryTint, border: `1px solid ${tokens.primary}33` }}>
          <Coins size={16} style={{ color: tokens.primary }} />
          <div>
            <div className="text-[10px]" style={{ color: tokens.muted }}>Expected pay</div>
            <div className="text-sm font-extrabold" style={{ color: tokens.primary }}>
              {naira(data?.totalPayNgn ?? 0)}
            </div>
          </div>
        </div>
      </div>

      {error ? <div className="mb-3"><Banner tone="error">{error}</Banner></div> : null}

      {loading && !data ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <Spinner label="Loading shifts" />
        </div>
      ) : data && data.shifts.length === 0 ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <EmptyState
            icon={<CalendarCheck2 size={20} />}
            title="No shifts claimed yet"
            body="Open the board and claim a shift that needs cover."
          />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {data?.shifts.map((shift) => (
            <div key={shift.id} className="rounded-2xl p-4 shadow-sm" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold" style={{ color: tokens.ink }}>
                      {shift.unitName}
                    </span>
                    <Pill tone={statusTone(shift.status)}>{statusLabel(shift.status)}</Pill>
                    {shift.visibility === "targeted" ? <Pill tone="open">Targeted</Pill> : null}
                  </div>
                  <div className="mt-1 text-xs" style={{ color: tokens.muted }}>
                    {longDateLabel(shift.slotDate)} · {timeOnly(shift.startAt, shift.timezone)} to {timeOnly(shift.endAt, shift.timezone)}
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: tokens.muted }}>
                    {shift.rosterName} · {shift.hospitalName} · claimed {relativeTime(shift.claimedAt)}
                  </div>
                  {shift.attendance ? (
                    <div className="mt-1 text-[11px]" style={{ color: tokens.muted }}>
                      {shift.attendance.signInAt
                        ? `Signed in ${timeOnly(shift.attendance.signInAt, shift.timezone)}`
                        : "Not signed in"}
                      {shift.attendance.signOutAt
                        ? ` · Signed out ${timeOnly(shift.attendance.signOutAt, shift.timezone)}`
                        : ""}
                    </div>
                  ) : null}
                  {shift.paymentStatus ? (
                    <div className="mt-1 flex items-center gap-1.5 text-[11px]" style={{ color: tokens.muted }}>
                      Payment
                      <Pill tone={paymentTone(shift.paymentStatus)}>{shift.paymentStatus}</Pill>
                    </div>
                  ) : null}
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-sm font-extrabold" style={{ color: tokens.primary }}>
                    {naira(shift.payNgn)}
                  </div>
                  <div className="text-[10px]" style={{ color: tokens.muted }}>pay</div>
                </div>
              </div>

              {shift.canReconfirm ? (
                <div className="mt-3 rounded-xl px-3 py-2.5 text-xs" style={{ background: tokens.amberTint, color: tokens.amberInk }}>
                  The time or pay for this shift changed. Confirm you still want it, or decline.
                </div>
              ) : null}

              {shift.cancelBlockedReason ? (
                <div
                  className="mt-3 rounded-xl px-3 py-2.5 text-xs"
                  style={{ background: tokens.amberTint, color: tokens.amberInk }}
                >
                  {shift.cancelBlockedReason}
                </div>
              ) : null}

              {shift.canReconfirm || shift.canCancel ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {shift.canReconfirm ? (
                    <>
                      <Button
                        size="sm"
                        variant="primary"
                        loading={busyId === shift.id}
                        onClick={() => void act(shift, "reconfirm")}
                      >
                        Reconfirm shift
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busyId === shift.id}
                        onClick={() => void act(shift, "decline")}
                      >
                        Decline
                      </Button>
                    </>
                  ) : null}
                  {shift.canCancel ? (
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busyId === shift.id}
                      onClick={() => {
                        if (
                          window.confirm(
                            "Release this shift? Your roster admins will be notified so they can find cover. This cannot be undone.",
                          )
                        ) {
                          void act(shift, "cancel");
                        }
                      }}
                    >
                      Release shift
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
