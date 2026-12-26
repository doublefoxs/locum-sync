import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSession } from "../context/SessionContext";
import {
  AlertTriangle,
  Copy,
  Download,
  Search,
  Wallet,
} from "lucide-react";
import {
  Banner,
  Button,
  EmptyState,
  Field,
  Modal,
  Pill,
  Select,
  Spinner,
  Textarea,
  TextInput,
} from "../components/ui";
import { api, apiText } from "../lib/api";
import { professionLabel } from "../lib/constants";
import { longDateLabel, naira, timeOnly, timeRange } from "../lib/format";
import { tokens } from "../lib/tokens";
import {
  accountNameMismatch,
  dateKey,
  monthRange,
  paymentAttendanceSummary,
  presetRange,
  type DatePreset,
  type TimingTone,
} from "../lib/financeReview";
import type { FinancePayment, FinanceResponse } from "../types";

type StatusFilter = "all" | "pending" | "confirmed" | "disputed" | "paid";
type SummaryKey = "pending" | "confirmed" | "queried" | "paid";
type ReviewState =
 { id: string; action: "query" | "undo_paid"; title: string; hint: string };
type ExportPrompt = { ids: string[]; totalNgn: number };

const cards: {
  filter: StatusFilter;
  summaryKey: SummaryKey | "all";
  label: string;
  sublabel: string;
  tone: "filled" | "open" | "danger" | "muted";
}[] = [
  { filter: "pending", summaryKey: "pending", label: "Needs review", sublabel: "Awaiting admin check", tone: "open" },
  { filter: "confirmed", summaryKey: "confirmed", label: "Confirmed", sublabel: "Payable now", tone: "filled" },
  { filter: "disputed", summaryKey: "queried", label: "Queried", sublabel: "Needs a decision", tone: "danger" },
  { filter: "paid", summaryKey: "paid", label: "Paid", sublabel: "Already settled", tone: "muted" },
  { filter: "all", summaryKey: "all", label: "Range total", sublabel: `All statuses`, tone: "muted" },
];

const tabs: { filter: StatusFilter; summaryKey: SummaryKey | "all"; label: string }[] = [
  { filter: "all", summaryKey: "all", label: "All" },
  { filter: "pending", summaryKey: "pending", label: "Needs review" },
  { filter: "confirmed", summaryKey: "confirmed", label: "Confirmed" },
  { filter: "disputed", summaryKey: "queried", label: "Queried" },
  { filter: "paid", summaryKey: "paid", label: "Paid" },
];

function statusLabel(payment: FinancePayment): string {
  if (payment.status === "pending") return "Needs review";
  if (payment.status === "disputed") return "Queried";
  return payment.status.charAt(0).toUpperCase() + payment.status.slice(1);
}

function statusTone(payment: FinancePayment): "danger" | "filled" | "muted" | "open" {
  if (payment.status === "pending") return "open";
  if (payment.status === "disputed") return "danger";
  if (payment.status === "paid") return "muted";
  return "filled";
}

function isReadyForPayment(payment: FinancePayment): boolean {
  return !payment.manualEntry || !!payment.manualApprovedAt;
}

function canConfirm(payment: FinancePayment): boolean {
  return payment.status === "pending" && isReadyForPayment(payment);
}

function canMarkPaid(payment: FinancePayment, canPay: boolean): boolean {
  return canPay && payment.status === "confirmed" && isReadyForPayment(payment);
}

function needsAttention(payment: FinancePayment): boolean {
  return (payment.flagged || payment.manualEntry) && !payment.manualApprovedAt;
}

function attentionReason(payment: FinancePayment): string | null {
  if (payment.manualEntry && !payment.manualApprovedAt) return "Manual attendance not approved";
  if (payment.flagged) return payment.flagReason || "Flagged by desk";
  return null;
}

function actionBlockReason(
  payment: FinancePayment,
  action: "confirm" | "mark_paid" | "query",
  canPay: boolean,
): string | null {
  if (action === "confirm") {
    if (payment.status !== "pending") return "Only Needs review rows can be confirmed.";
    if (!isReadyForPayment(payment)) return "Approve the manual attendance entry first.";
    return null;
  }
  if (action === "mark_paid") {
    if (!canPay) return "Only super admins can mark payments paid.";
    if (payment.status !== "confirmed") return "Confirm the shift first.";
    if (!isReadyForPayment(payment)) return "Approve the manual attendance entry first.";
    return null;
  }
  if (payment.status !== "pending") return "Only Needs review rows can be queried.";
  return null;
}

function withTooltip(node: ReactNode, reason: string | null): ReactNode {
  if (!reason) return node;
  return (
    <span className="inline-flex" title={reason}>
      {node}
    </span>
  );
}

function reviewTitle(action: ReviewState["action"]): string {
  return action === "query" ? "Query this payment" : "Undo paid marker";
}

function reviewHint(action: ReviewState["action"]): string {
  return action === "query"
    ? "Tell the super admin what looks wrong."
    : "Explain why this payment is being returned to confirmed.";
}

function timingTone(tone: TimingTone): "danger" | "filled" | "muted" | "open" {
  if (tone === "open") return "open";
  if (tone === "danger") return "danger";
  if (tone === "muted") return "muted";
  return "filled";
}

export function FinancePage() {
  const { me } = useSession();
  const canPay = !!me?.isSuperAdmin;

  const [data, setData] = useState<FinanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [datePreset, setDatePreset] = useState<DatePreset>("this_month");
  const [customFrom, setCustomFrom] = useState(() => monthRange(dateKey().slice(0, 7)).from);
  const [customTo, setCustomTo] = useState(() => monthRange(dateKey().slice(0, 7)).to);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [staffSearch, setStaffSearch] = useState("");
  const [unitFilter, setUnitFilter] = useState("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [copiedStaffId, setCopiedStaffId] = useState<string | null>(null);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [exportPrompt, setExportPrompt] = useState<ExportPrompt | null>(null);
  const [accountabilityOpen, setAccountabilityOpen] = useState(false);

  const range = useMemo(
    () => presetRange(datePreset, customFrom, customTo),
    [customFrom, customTo, datePreset],
  );

  const load = useCallback(async (from: string, to: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const query = new URLSearchParams({ from, to });
      const response = await api<FinanceResponse>(`/finance/shifts?${query.toString()}`);
      setData(response);
    } catch (error) {
      setData(null);
      setLoadError((error as Error).message || "Could not load payments.");
    } finally {
      setLoading(false);
    }
  }, []);

  const reload = useCallback(
    () => load(range.from, range.to),
    [load, range.from, range.to],
  );

  useEffect(() => {
    if (!range.from || !range.to || range.from > range.to) {
      setLoadError("Choose a valid start and end date.");
      setLoading(false);
      return;
    }
    void reload();
  }, [range.from, range.to, reload]);

  const summary = data?.summary;
  const rangeTotal = data?.payments.reduce((sum, payment) => sum + payment.amountNgn, 0) ?? 0;
  const units = useMemo(
    () =>
      Array.from(new Set(data?.payments.map((payment) => payment.unitName) ?? [])).sort((a, b) =>
        a.localeCompare(b),
      ),
    [data],
  );

  const filteredPayments = useMemo(() => {
    const query = staffSearch.trim().toLowerCase();
    return (data?.payments ?? [])
      .filter((payment) => statusFilter === "all" || payment.status === statusFilter)
      .filter((payment) => unitFilter === "all" || payment.unitName === unitFilter)
      .filter((payment) => !query || payment.staffName.toLowerCase().includes(query));
  }, [data, staffSearch, statusFilter, unitFilter]);

  const groups = useMemo(() => {
    const byStaff = new Map<string, FinancePayment[]>();
    for (const payment of filteredPayments) {
      const rows = byStaff.get(payment.staffId) ?? [];
      rows.push(payment);
      byStaff.set(payment.staffId, rows);
    }
    return Array.from(byStaff.entries())
      .map(([staffId, payments]) => ({
        staffId,
        staffName: payments[0].staffName,
        payments: [...payments].sort((a, b) => b.slotDate.localeCompare(a.slotDate)),
        subtotalNgn: payments.reduce((sum, payment) => sum + payment.amountNgn, 0),
      }))
      .sort((a, b) => a.staffName.localeCompare(b.staffName));
  }, [filteredPayments]);

  const selectedConfirmIds = filteredPayments
    .filter((payment) => selected.has(payment.id) && canConfirm(payment))
    .map((payment) => payment.id);
  const selectedPaidIds = filteredPayments
    .filter((payment) => selected.has(payment.id) && canMarkPaid(payment, canPay))
    .map((payment) => payment.id);
  const selectableIds = filteredPayments
    .filter((payment) => canConfirm(payment) || canMarkPaid(payment, canPay))
    .map((payment) => payment.id);

  function cardValue(summaryKey: SummaryKey | "all"): { count: number; totalNgn: number } {
    if (summaryKey === "all") {
      return { count: data?.payments.length ?? 0, totalNgn: rangeTotal };
    }
    return summary?.[summaryKey] ?? { count: 0, totalNgn: 0 };
  }

  function tabCount(summaryKey: SummaryKey | "all"): number {
    return cardValue(summaryKey).count;
  }

  function toggleSelection(id: string, checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleMany(ids: string[], checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  async function applyAction(id: string, action: "approve" | "confirm" | "requeue") {
    setBusy(true);
    setBanner(null);
    try {
      await api(`/payments/${id}`, { method: "PATCH", body: { action } });
      setBanner({
        tone: "success",
        text:
          action === "approve"
            ? "Manual attendance approved. You can now confirm this shift."
            : action === "confirm"
              ? "Shift confirmed and ready for payment."
              : "Shift returned to Needs review.",
      });
      await reload();
    } catch (error) {
      setBanner({ tone: "error", text: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function bulkAction(action: "confirm" | "mark_paid", ids: string[]) {
    if (!ids.length) return;
    setBusy(true);
    setBanner(null);
    try {
      await api("/payments/bulk", { method: "POST", body: { action, ids } });
      setSelected(new Set());
      setBanner({
        tone: "success",
        text:
          action === "confirm"
            ? `${ids.length} shift${ids.length === 1 ? "" : "s"} confirmed.`
            : `${ids.length} payment${ids.length === 1 ? "" : "s"} marked paid.`,
      });
      await reload();
    } catch (error) {
      setBanner({ tone: "error", text: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function openReview(payment: FinancePayment, action: ReviewState["action"]) {
    setReview({
      id: payment.id,
      action,
      title: reviewTitle(action),
      hint: reviewHint(action),
    });
    setReviewNote("");
  }

  async function submitReview() {
    if (!review) return;
    setBusy(true);
    setBanner(null);
    try {
      await api(`/payments/${review.id}`, {
        method: "PATCH",
        body: { action: review.action, note: reviewNote.trim() },
      });
      setBanner({
        tone: "success",
        text:
          review.action === "query"
            ? "Payment queried. Super admin has been notified."
            : "Payment returned to Confirmed.",
      });
      setReview(null);
      setReviewNote("");
      await reload();
    } catch (error) {
      setBanner({ tone: "error", text: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function changePreset(next: DatePreset) {
    if (next === "custom") {
      setCustomFrom(range.from);
      setCustomTo(range.to);
    }
    setDatePreset(next);
  }

  function exportConfirmed() {
    const confirmed = (data?.payments ?? []).filter(
      (payment) => payment.status === "confirmed" && isReadyForPayment(payment),
    );
    if (!confirmed.length) {
      setBanner({ tone: "error", text: "Confirm shifts before exporting." });
      return;
    }
    setExportPrompt({
      ids: confirmed.map((payment) => payment.id),
      totalNgn: confirmed.reduce((sum, payment) => sum + payment.amountNgn, 0),
    });
  }

  async function finishExport(markPaid: boolean) {
    if (!exportPrompt) return;
    setBusy(true);
    setBanner(null);
    try {
      const query = new URLSearchParams({ from: range.from, to: range.to });
      const csv = await apiText(`/finance/export?${query.toString()}`);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `locum-sync-payments-${range.from}-to-${range.to}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      if (markPaid) {
        await api("/payments/bulk", {
          method: "POST",
          body: { action: "mark_paid", ids: exportPrompt.ids },
        });
      }
      setBanner({
        tone: "success",
        text: markPaid
          ? "CSV downloaded and rows marked paid."
          : "CSV downloaded. Rows remain confirmed.",
      });
      setExportPrompt(null);
      setSelected(new Set());
      await reload();
    } catch (error) {
      setBanner({ tone: "error", text: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function exportAccountability(scope: "checked_in" | "booked") {
    setBusy(true);
    setBanner(null);
    try {
      const query = new URLSearchParams({
        from: range.from,
        to: range.to,
        scope,
      });
      const csv = await apiText(`/finance/accountability-export?${query.toString()}`);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `locum-sync-accountability-${scope}-${range.from}-to-${range.to}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setBanner({
        tone: "success",
        text:
          scope === "checked_in"
            ? "Accountability CSV downloaded (checked-in staff only)."
            : "Accountability CSV downloaded (all booked staff).",
      });
      setAccountabilityOpen(false);
    } catch (error) {
      setBanner({ tone: "error", text: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function copyAccountNumber(payment: FinancePayment) {
    if (!canPay || !payment.accountNumber) return;
    try {
      await navigator.clipboard.writeText(payment.accountNumber);
      setCopiedStaffId(payment.staffId);
      window.setTimeout(() => setCopiedStaffId(null), 1800);
    } catch {
      setBanner({ tone: "error", text: "Could not copy account number." });
    }
  }

  function renderActions(payment: FinancePayment): ReactNode {
    const approveNeeded = payment.manualEntry && !payment.manualApprovedAt;
    const confirmReason = actionBlockReason(payment, "confirm", canPay);
    const paidReason = actionBlockReason(payment, "mark_paid", canPay);
    const queryReason = actionBlockReason(payment, "query", canPay);
    const next =
      approveNeeded
        ? "approve"
        : !confirmReason
          ? "confirm"
          : !paidReason
            ? "mark_paid"
            : payment.status === "disputed"
              ? "requeue"
              : null;
    const blocked = (reason: string | null) => (busy ? "Another action is in progress." : reason);

    return (
      <div className="flex flex-wrap items-center gap-2">
        {approveNeeded ? (
          <Button
            size="sm"
            variant={next === "approve" ? "primary" : "secondary"}
            disabled={busy}
            onClick={() => void applyAction(payment.id, "approve")}
          >
            0 · Approve entry
          </Button>
        ) : null}
        {approveNeeded || payment.status === "pending"
          ? withTooltip(
              <Button
                size="sm"
                variant={next === "confirm" ? "primary" : "secondary"}
                disabled={busy || !!confirmReason}
                onClick={() => void applyAction(payment.id, "confirm")}
              >
                1 · Confirm
              </Button>,
              blocked(confirmReason),
            )
          : null}
        {payment.status === "confirmed"
          ? withTooltip(
              <Button
                size="sm"
                variant={next === "mark_paid" ? "primary" : "secondary"}
                disabled={busy || !!paidReason}
                onClick={() => void bulkAction("mark_paid", [payment.id])}
              >
                2 · Mark paid
              </Button>,
              blocked(paidReason),
            )
          : null}
        {payment.status === "pending"
          ? withTooltip(
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || !!queryReason}
                onClick={() => openReview(payment, "query")}
              >
                Query
              </Button>,
              blocked(queryReason),
            )
          : null}
        {payment.status === "disputed" ? (
          <Button
            size="sm"
            variant={next === "requeue" ? "primary" : "secondary"}
            disabled={busy}
            onClick={() => void applyAction(payment.id, "requeue")}
          >
            Re-queue
          </Button>
        ) : null}
        {canPay && payment.status === "paid" ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => openReview(payment, "undo_paid")}
          >
            Undo paid
          </Button>
        ) : null}
      </div>
    );
  }

  function renderGroupHeader(group: (typeof groups)[number]): ReactNode {
    const bank = group.payments.find(
      (payment) => payment.bankName || payment.accountNumber || payment.accountName,
    );
    const groupEligible = group.payments.filter(
      (payment) => canConfirm(payment) || canMarkPaid(payment, canPay),
    );
    return (
      <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="checkbox"
              aria-label={`Select eligible payments for ${group.staffName}`}
              checked={groupEligible.length > 0 && groupEligible.every((payment) => selected.has(payment.id))}
              onChange={(event) =>
                toggleMany(groupEligible.map((payment) => payment.id), event.target.checked)
              }
              style={{ accentColor: tokens.primary }}
            />
            <div>
              <strong style={{ color: tokens.ink }}>{group.staffName}</strong>
              <div className="text-xs" style={{ color: tokens.muted }}>
                {professionLabel(group.payments[0].professionCode)}
              </div>
            </div>
            <Pill tone="muted">{group.payments.length} shifts</Pill>
          </div>
          <strong className="finance-money text-right" style={{ color: tokens.ink }}>
            {naira(group.subtotalNgn)}
          </strong>
        </div>
        {canPay ? (
          bank ? (
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" style={{ color: tokens.muted }}>
              <span>Bank: <strong style={{ color: tokens.ink }}>{bank.bankName ?? "—"}</strong></span>
              <span>Account: <strong style={{ color: tokens.ink }}>{bank.accountNumber ?? "—"}</strong></span>
              <span>Name: <strong style={{ color: tokens.ink }}>{bank.accountName ?? "—"}</strong></span>
              {bank.paymentReference ? (
                <span>Ref: <strong style={{ color: tokens.ink }}>{bank.paymentReference}</strong></span>
              ) : null}
              {withTooltip(
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void copyAccountNumber(bank)}
                  disabled={!bank.accountNumber}
                  aria-label={`Copy account number for ${group.staffName}`}
                >
                  <Copy size={13} /> {copiedStaffId === group.staffId ? "Copied" : "Copy"}
                </Button>,
                !bank.accountNumber ? "No account number on file." : null,
              )}
              {accountNameMismatch(group.staffName, bank.accountName) ? (
                <span className="flex items-center gap-1 font-semibold" style={{ color: tokens.danger }}>
                  <AlertTriangle size={13} /> Account name differs from staff name — check before paying.
                </span>
              ) : null}
            </div>
          ) : (
            <div className="mt-2 text-xs" style={{ color: tokens.muted }}>Bank details not on file.</div>
          )
        ) : null}
      </>
    );
  }

  function renderPaymentFields(payment: FinancePayment): ReactNode {
    const attendance = paymentAttendanceSummary(payment);
    const reason = attentionReason(payment);
    return (
      <>
        <div className="text-sm font-semibold" style={{ color: tokens.ink }}>
          {longDateLabel(payment.slotDate)}
        </div>
        <div className="text-xs" style={{ color: tokens.muted }}>
          {timeRange(payment.startTime, payment.endTime, payment.timezone)}
        </div>
        <div className="text-xs" style={{ color: tokens.muted }}>
          {payment.unitName} · {professionLabel(payment.professionCode)}
        </div>
        <div className="text-xs" style={{ color: tokens.muted }}>{payment.rosterName}</div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Pill tone={timingTone(attendance.timingTone)}>{attendance.timing}</Pill>
          <Pill tone="muted">{attendance.methodLabel}</Pill>
          <span className="text-xs" style={{ color: tokens.muted }}>
            {attendance.hoursWorked ? `${attendance.hoursWorked} worked` : "No time recorded"}
          </span>
        </div>
        <div className="mt-1 text-xs" style={{ color: tokens.muted }}>
          In {payment.signInAt ? timeOnly(payment.signInAt, payment.timezone) : "—"} · Out {payment.signOutAt ? timeOnly(payment.signOutAt, payment.timezone) : "—"}
        </div>
        {payment.signInDeviceName || payment.signOutDeviceName ? (
          <div className="text-xs" style={{ color: tokens.muted }}>
            Desk: {payment.signInDeviceName ?? payment.signOutDeviceName}
          </div>
        ) : null}
        {payment.manualEntry ? (
          <div className="mt-1 text-xs" style={{ color: tokens.muted }}>
            Manual by {payment.manualEnteredByName ?? "admin"}
            {payment.manualEnteredDeviceName ? ` · ${payment.manualEnteredDeviceName}` : ""}
            {payment.manualReason ? ` · ${payment.manualReason}` : ""}
          </div>
        ) : null}
        {payment.manualApprovedByName ? (
          <div className="text-xs" style={{ color: tokens.primary }}>
            Approved by {payment.manualApprovedByName}
          </div>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Pill tone={statusTone(payment)}>{statusLabel(payment)}</Pill>
          {needsAttention(payment) ? (
            <span className="flex items-center gap-1 text-xs font-semibold" style={{ color: tokens.danger }}>
              <AlertTriangle size={12} /> {reason}
            </span>
          ) : null}
        </div>
        {payment.confirmedByName ? (
          <div className="text-xs" style={{ color: tokens.muted }}>Confirmed by {payment.confirmedByName}</div>
        ) : null}
        {payment.paidByName ? (
          <div className="text-xs" style={{ color: tokens.muted }}>Paid by {payment.paidByName}</div>
        ) : null}
      </>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: tokens.ink }}>Payments</h1>
          <p className="text-sm" style={{ color: tokens.muted }}>
            Admin money view. Attendance is checked before anything becomes payable.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void reload()} disabled={loading || busy}>
            Refresh
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<Download size={14} />}
            onClick={() => setAccountabilityOpen(true)}
            disabled={busy}
          >
            Accountability CSV
          </Button>
          {withTooltip(
            <Button
              size="sm"
              onClick={exportConfirmed}
              disabled={busy || (summary?.confirmed.count ?? 0) === 0}
            >
              Export confirmed ({summary?.confirmed.count ?? 0}) · {naira(summary?.confirmed.totalNgn ?? 0)}
            </Button>,
            busy
              ? "Another action is in progress."
              : (summary?.confirmed.count ?? 0) === 0
                ? "Confirm at least one shift before exporting."
                : null,
          )}
        </div>
      </div>

      {banner ? <Banner tone={banner.tone}>{banner.text}</Banner> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {cards.map((card) => {
          const value = cardValue(card.summaryKey);
          const active = statusFilter === card.filter;
          return (
            <button
              key={card.filter}
              type="button"
              aria-pressed={active}
              onClick={() => setStatusFilter(card.filter)}
              className="rounded-2xl border p-4 text-left transition hover:-translate-y-0.5"
              style={{
                background: tokens.surface,
                borderColor: active ? tokens.primary : tokens.border,
                boxShadow: active ? `0 0 0 2px ${tokens.primary}22` : "none",
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: tokens.muted }}>
                  {card.label}
                </span>
                <Pill tone={card.tone}>{value.count}</Pill>
              </div>
              <div className="finance-money mt-2 text-right text-xl font-bold" style={{ color: tokens.ink }}>
                {naira(value.totalNgn)}
              </div>
              <div className="text-xs" style={{ color: tokens.muted }}>{card.sublabel}</div>
            </button>
          );
        })}
      </div>

      <div
        className="flex flex-wrap items-end gap-3 rounded-2xl border p-3"
        style={{ background: tokens.surface, borderColor: tokens.border }}
      >
        <div className="w-44">
          <Field label="Date range">
            <Select
              value={datePreset}
              onChange={(event) => changePreset(event.target.value as DatePreset)}
              aria-label="Date range"
            >
              <option value="this_month">This month</option>
              <option value="last_7_days">Last 7 days</option>
              <option value="last_month">Last 1 month</option>
              <option value="custom">Custom</option>
            </Select>
          </Field>
        </div>
        {datePreset === "custom" ? (
          <>
            <div className="w-40">
              <Field label="From">
                <TextInput
                  type="date"
                  value={customFrom}
                  max={customTo}
                  onChange={(event) => setCustomFrom(event.target.value)}
                  aria-label="Custom range start date"
                />
              </Field>
            </div>
            <div className="w-40">
              <Field label="To">
                <TextInput
                  type="date"
                  value={customTo}
                  min={customFrom}
                  onChange={(event) => setCustomTo(event.target.value)}
                  aria-label="Custom range end date"
                />
              </Field>
            </div>
          </>
        ) : null}
        <div className="ml-auto text-sm" style={{ color: tokens.muted }}>
          {longDateLabel(range.from)} – {longDateLabel(range.to)}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <button
              key={tab.filter}
              type="button"
              onClick={() => setStatusFilter(tab.filter)}
              className="rounded-full border px-3 py-1.5 text-sm font-semibold"
              style={{
                background: statusFilter === tab.filter ? tokens.ink : tokens.surface,
                borderColor: statusFilter === tab.filter ? tokens.ink : tokens.border,
                color: statusFilter === tab.filter ? "#fff" : tokens.muted,
              }}
            >
              {tab.label} <span style={{ opacity: 0.75 }}>{tabCount(tab.summaryKey)}</span>
            </button>
          ))}
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative min-w-[200px] flex-1">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
              style={{ color: tokens.muted }}
            />
            <TextInput
              value={staffSearch}
              onChange={(event) => setStaffSearch(event.target.value)}
              placeholder="Search staff"
              aria-label="Search staff"
              style={{ paddingLeft: 32 }}
            />
          </div>
          <div className="w-full sm:w-44">
            <Select
              value={unitFilter}
              onChange={(event) => setUnitFilter(event.target.value)}
              aria-label="Filter by unit"
            >
              <option value="all">All units</option>
              {units.map((unit) => (
                <option key={unit} value={unit}>{unit}</option>
              ))}
            </Select>
          </div>
        </div>
      </div>

      {selected.size > 0 ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
          style={{ background: tokens.surface, borderColor: tokens.border }}
        >
          <span className="text-sm font-semibold" style={{ color: tokens.ink }}>
            {selected.size} selected
          </span>
          <div className="flex flex-wrap gap-2">
            {withTooltip(
              <Button
                size="sm"
                disabled={busy || !selectedConfirmIds.length}
                onClick={() => void bulkAction("confirm", selectedConfirmIds)}
              >
                1 · Confirm selected ({selectedConfirmIds.length})
              </Button>,
              busy
                ? "Another action is in progress."
                : !selectedConfirmIds.length
                  ? "Select Needs review rows with approved attendance."
                  : null,
            )}
            {canPay
              ? withTooltip(
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy || !selectedPaidIds.length}
                    onClick={() => void bulkAction("mark_paid", selectedPaidIds)}
                  >
                    2 · Mark selected paid ({selectedPaidIds.length})
                  </Button>,
                  busy
                    ? "Another action is in progress."
                    : !selectedPaidIds.length
                      ? "Select confirmed rows with approved attendance."
                      : null,
                )
              : null}
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 py-16" role="status">
          <Spinner />
          <span className="text-sm" style={{ color: tokens.muted }}>Loading payments…</span>
        </div>
      ) : loadError ? (
        <div className="rounded-2xl border" style={{ background: tokens.surface, borderColor: tokens.border }}>
          <EmptyState
            icon={<AlertTriangle size={28} />}
            title="Could not load payments"
            body={loadError}
          />
          <div className="flex justify-center pb-6">
            <Button variant="secondary" onClick={() => void reload()}>Try again</Button>
          </div>
        </div>
      ) : !data?.payments.length ? (
        <EmptyState
          icon={<Wallet size={28} />}
          title="No payments in this range"
          body="Try another date range or confirm some shifts."
        />
      ) : !filteredPayments.length ? (
        <div className="rounded-2xl border" style={{ background: tokens.surface, borderColor: tokens.border }}>
          <EmptyState
            icon={<Search size={28} />}
            title="No matching payments"
            body="Try another status, staff name or unit."
          />
          <div className="flex justify-center pb-6">
            <Button
              variant="secondary"
              onClick={() => {
                setStatusFilter("all");
                setStaffSearch("");
                setUnitFilter("all");
              }}
            >
              Clear filters
            </Button>
          </div>
        </div>
      ) : (
        <>
        <div className="finance-table-view overflow-x-auto rounded-2xl border" style={{ borderColor: tokens.border }}>
          <table className="w-full min-w-[980px] text-sm" style={{ background: tokens.surface }}>
            <thead style={{ background: tokens.bg }}>
              <tr className="text-left text-xs uppercase tracking-wide" style={{ color: tokens.muted }}>
                <th className="px-3 py-3">
                  <input
                    type="checkbox"
                    aria-label="Select all eligible payments"
                    checked={selectableIds.length > 0 && selectableIds.every((id) => selected.has(id))}
                    onChange={(event) => toggleMany(selectableIds, event.target.checked)}
                    style={{ accentColor: tokens.primary }}
                  />
                </th>
                <th className="px-3 py-3">Shift</th>
                <th className="px-3 py-3">Attendance</th>
                <th className="px-3 py-3 text-right">Amount</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Action</th>
              </tr>
            </thead>
            {groups.map((group) => {
              return (
                <tbody key={group.staffId} style={{ borderTop: `2px solid ${tokens.border}` }}>
                  <tr style={{ background: `${tokens.bg}88` }}>
                    <td colSpan={6} className="px-3 py-3">
                      {renderGroupHeader(group)}
                    </td>
                  </tr>
                  {group.payments.map((payment) => {
                    const attendance = paymentAttendanceSummary(payment);
                    const reason = attentionReason(payment);
                    const selectable = canConfirm(payment) || canMarkPaid(payment, canPay);
                    return (
                      <tr key={payment.id} style={{ borderTop: `1px solid ${tokens.border}` }}>
                        <td className="px-3 py-3 align-top">
                          <input
                            type="checkbox"
                            aria-label={`Select ${longDateLabel(payment.slotDate)} payment`}
                            checked={selected.has(payment.id)}
                            disabled={!selectable}
                            onChange={(event) => toggleSelection(payment.id, event.target.checked)}
                            style={{ accentColor: tokens.primary }}
                          />
                        </td>
                        <td className="px-3 py-3 align-top">
                          <div className="font-semibold" style={{ color: tokens.ink }}>{longDateLabel(payment.slotDate)}</div>
                          <div className="text-xs" style={{ color: tokens.muted }}>
                            {timeRange(payment.startTime, payment.endTime, payment.timezone)}
                          </div>
                          <div className="text-xs" style={{ color: tokens.muted }}>
                            {payment.unitName} · {professionLabel(payment.professionCode)}
                          </div>
                          <div className="text-xs" style={{ color: tokens.muted }}>{payment.rosterName}</div>
                        </td>
                        <td className="px-3 py-3 align-top">
                          <div className="flex flex-wrap items-center gap-2">
                            <Pill tone={timingTone(attendance.timingTone)}>{attendance.timing}</Pill>
                            <Pill tone="muted">{attendance.methodLabel}</Pill>
                            <span className="text-xs" style={{ color: tokens.muted }}>
                              {attendance.hoursWorked ? `${attendance.hoursWorked} worked` : "No time recorded"}
                            </span>
                          </div>
                          <div className="mt-1 text-xs" style={{ color: tokens.muted }}>
                            In {payment.signInAt ? timeOnly(payment.signInAt, payment.timezone) : "—"} · Out {payment.signOutAt ? timeOnly(payment.signOutAt, payment.timezone) : "—"}
                          </div>
                          {payment.signInDeviceName || payment.signOutDeviceName ? (
                            <div className="text-xs" style={{ color: tokens.muted }}>
                              Desk: {payment.signInDeviceName ?? payment.signOutDeviceName}
                            </div>
                          ) : null}
                          {payment.manualEntry ? (
                            <div className="mt-1 text-xs" style={{ color: tokens.muted }}>
                              Manual by {payment.manualEnteredByName ?? "admin"}
                              {payment.manualEnteredDeviceName ? ` · ${payment.manualEnteredDeviceName}` : ""}
                              {payment.manualReason ? ` · ${payment.manualReason}` : ""}
                            </div>
                          ) : null}
                          {payment.manualApprovedByName ? (
                            <div className="text-xs" style={{ color: tokens.primary }}>
                              Approved by {payment.manualApprovedByName}
                            </div>
                          ) : null}
                        </td>
                        <td className="finance-money px-3 py-3 text-right align-top">
                          <div className="font-bold" style={{ color: tokens.ink }}>{naira(payment.amountNgn)}</div>
                          {payment.customPay ? (
                            <div className="mt-1"><Pill tone="open">Custom pay</Pill></div>
                          ) : null}
                        </td>
                        <td className="px-3 py-3 align-top">
                          <Pill tone={statusTone(payment)}>{statusLabel(payment)}</Pill>
                          {needsAttention(payment) ? (
                            <div className="mt-1 flex items-center gap-1 text-xs font-semibold" style={{ color: tokens.danger }}>
                              <AlertTriangle size={12} /> {reason}
                            </div>
                          ) : null}
                          {payment.confirmedByName ? (
                            <div className="text-xs" style={{ color: tokens.muted }}>Confirmed by {payment.confirmedByName}</div>
                          ) : null}
                          {payment.paidByName ? (
                            <div className="text-xs" style={{ color: tokens.muted }}>Paid by {payment.paidByName}</div>
                          ) : null}
                        </td>
                        <td className="px-3 py-3 align-top">
                          <div style={{ minWidth: 200 }}>{renderActions(payment)}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              );
            })}
          </table>
        </div>
        <div className="finance-card-view space-y-3">
          {groups.map((group) => (
            <section
              key={group.staffId}
              className="rounded-2xl border p-4"
              style={{ background: tokens.surface, borderColor: tokens.border }}
            >
              {renderGroupHeader(group)}
              <div className="mt-3 space-y-3">
                {group.payments.map((payment) => {
                  const selectable = canConfirm(payment) || canMarkPaid(payment, canPay);
                  return (
                    <article
                      key={payment.id}
                      className="rounded-xl border p-3"
                      style={{ borderColor: tokens.border }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <label className="flex items-center gap-2 text-xs font-semibold" style={{ color: tokens.muted }}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${longDateLabel(payment.slotDate)} payment`}
                            checked={selected.has(payment.id)}
                            disabled={!selectable}
                            onChange={(event) => toggleSelection(payment.id, event.target.checked)}
                            style={{ accentColor: tokens.primary }}
                          />
                          Select for bulk action
                        </label>
                        <div className="finance-money text-right font-bold" style={{ color: tokens.ink }}>
                          {naira(payment.amountNgn)}
                        </div>
                      </div>
                      <div className="mt-2">{renderPaymentFields(payment)}</div>
                      {payment.customPay ? (
                        <div className="mt-2"><Pill tone="open">Custom pay</Pill></div>
                      ) : null}
                      <div className="mt-3">{renderActions(payment)}</div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
        </>
      )}

      <Modal
        open={!!review}
        title={review?.title ?? ""}
        subtitle={review?.hint}
        onClose={() => setReview(null)}
      >
        <div className="space-y-4">
          <Field label="Note" hint={reviewHint(review?.action ?? "query")}>
            <Textarea
              rows={3}
              value={reviewNote}
              onChange={(event) => setReviewNote(event.target.value)}
              placeholder="Why is this being changed?"
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReview(null)}>Cancel</Button>
            <Button disabled={busy || !reviewNote.trim()} onClick={() => void submitReview()}>
              Save change
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!exportPrompt}
        title="Confirmed payment export"
        subtitle="The CSV includes only confirmed shifts with approved attendance."
        onClose={() => setExportPrompt(null)}
      >
        <div className="space-y-4">
          <div className="rounded-xl border p-4 text-sm" style={{ borderColor: tokens.border }}>
            <div><strong style={{ color: tokens.ink }}>{exportPrompt?.ids.length ?? 0}</strong> rows</div>
            <div className="finance-money text-right"><strong style={{ color: tokens.ink }}>{naira(exportPrompt?.totalNgn ?? 0)}</strong> total</div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => void finishExport(false)}>
              Download only
            </Button>
            <Button disabled={busy} onClick={() => void finishExport(true)}>
              Download & mark paid
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={accountabilityOpen}
        title="Finance accountability export"
        subtitle={`All shifts in range ${range.from} to ${range.to} (drafts, needs cover, filled, awaiting confirmation).`}
        onClose={() => setAccountabilityOpen(false)}
      >
        <div className="space-y-4">
          <div className="rounded-xl border p-4 text-sm" style={{ borderColor: tokens.border, color: tokens.muted }}>
            <p><strong style={{ color: tokens.ink }}>Option 1:</strong> only people who checked in.</p>
            <p className="mt-2"><strong style={{ color: tokens.ink }}>Option 2:</strong> everyone that was booked (including not checked in / awaiting confirmation / no-show).</p>
            <p className="mt-2">Each row includes shift status and expected pay (NGN), whether or not the shift was filled.</p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => void exportAccountability("checked_in")}>
              Checked in only
            </Button>
            <Button disabled={busy} onClick={() => void exportAccountability("booked")}>
              Everyone booked
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default FinancePage;
