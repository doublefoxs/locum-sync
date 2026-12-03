import { useCallback, useEffect, useState } from "react";
import { Copy, RefreshCw, Search, Shield, Users, X } from "lucide-react";
import { Banner, Button, EmptyState, Pill, Progress, Select, Spinner, TextInput } from "../components/ui";
import { useSession } from "../context/SessionContext";
import { nyscStatusLabel, professionLabel } from "../lib/constants";
import { api, ApiError } from "../lib/api";
import { longDateLabel, naira, relativeTime } from "../lib/format";
import { tokens } from "../lib/tokens";
import type {
  AccessEntry,
  AccessResponse,
  DoctorSearchResponse,
  InviteSettings,
  NyscStatus,
  RosterListResponse,
} from "../types";

type Tab = "pending" | "active" | "all";

function statusTone(status: string): "filled" | "open" | "muted" | "danger" {
  if (status === "active") return "filled";
  if (status === "pending") return "open";
  if (status === "suspended") return "danger";
  return "muted";
}

function nyscTone(status: NyscStatus): "filled" | "open" | "muted" {
  if (status === "completed") return "filled";
  if (status === "in_progress") return "open";
  return "muted";
}

export function AdminStaffPage() {
  const { me, selectedRosterId, selectRoster } = useSession();
  const [rosterId, setRosterId] = useState<string | null>(null);
  const [rosterName, setRosterName] = useState("Roster");
  const [rosterOptions, setRosterOptions] = useState<
    RosterListResponse["rosters"]
  >([]);
  const [access, setAccess] = useState<AccessResponse | null>(null);
  const [invite, setInvite] = useState<InviteSettings | null>(null);
  const [tab, setTab] = useState<Tab>("pending");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [doctorQuery, setDoctorQuery] = useState("");
  const [doctorResults, setDoctorResults] = useState<
    DoctorSearchResponse["doctors"]
  >([]);
  const [doctorSearching, setDoctorSearching] = useState(false);
  const [doctorError, setDoctorError] = useState("");

  useEffect(() => {
    const choose = async () => {
      try {
        const list = await api<RosterListResponse>("/rosters");
        const options = list.rosters.filter((item) => item.canManage);
        const chosen =
          options.find((item) => item.id === selectedRosterId) ?? options[0] ?? null;
        setRosterOptions(options);
        setRosterId(chosen?.id ?? null);
        setRosterName(chosen?.name ?? "Roster");
        if (chosen && chosen.id !== selectedRosterId) selectRoster(chosen.id);
        if (!chosen) {
          setError("No roster is available for this admin account.");
          setLoading(false);
        }
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not load rosters.");
        setLoading(false);
      }
    };
    void choose();
  }, [selectedRosterId, selectRoster]);

  const load = useCallback(async () => {
    if (!rosterId) return;
    setLoading(true);
    setError("");
    try {
      const [nextAccess, nextInvite] = await Promise.all([
        api<AccessResponse>(`/rosters/${rosterId}/access`),
        api<InviteSettings>(`/rosters/${rosterId}/invite`),
      ]);
      setAccess(nextAccess);
      setInvite(nextInvite);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load staff.");
    } finally {
      setLoading(false);
    }
  }, [rosterId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const query = doctorQuery.trim();
    if (!rosterId || query.length < 2) {
      setDoctorResults([]);
      setDoctorSearching(false);
      setDoctorError("");
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setDoctorSearching(true);
      setDoctorError("");
      try {
        const result = await api<DoctorSearchResponse>(
          `/rosters/${rosterId}/doctors?q=${encodeURIComponent(query)}`,
        );
        if (!cancelled) setDoctorResults(result.doctors);
      } catch (err) {
        if (!cancelled) {
          setDoctorError(
            err instanceof ApiError ? err.message : "Could not search doctors.",
          );
        }
      } finally {
        if (!cancelled) setDoctorSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [doctorQuery, rosterId]);

  const act = async (entry: AccessEntry, action: string) => {
    if (!rosterId) return;
    setBusyId(entry.staffId);
    setError("");
    setNotice("");
    try {
      await api(`/rosters/${rosterId}/access/${entry.staffId}`, {
        method: "PATCH",
        body: { action },
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update access.");
    } finally {
      setBusyId(null);
    }
  };

  const toggleInvite = async () => {
    if (!rosterId || !invite) return;
    setBusyId("invite");
    setError("");
    try {
      await api(`/rosters/${rosterId}/invite`, {
        method: "PATCH",
        body: { active: !invite.rosterInviteActive },
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update invite.");
    } finally {
      setBusyId(null);
    }
  };

  const regenerate = async () => {
    if (!rosterId) return;
    setBusyId("invite");
    setError("");
    try {
      await api(`/rosters/${rosterId}/invite/regenerate`, { method: "POST" });
      setNotice("A new invite link was created. The old link no longer works.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not regenerate invite.");
    } finally {
      setBusyId(null);
    }
  };

  const copyInvite = async () => {
    if (!invite) return;
    const url = `${window.location.origin}/join/${invite.hospitalInviteSlug}/${invite.rosterSlug}`;
    try {
      await navigator.clipboard.writeText(url);
      setNotice("Invite link copied.");
    } catch {
      setNotice(url);
    }
  };

  const entries = (access?.entries ?? []).filter((entry) =>
    tab === "all" ? true : entry.status === tab,
  );

  return (
    <div className="flex flex-col gap-4">
      <div>
        {rosterOptions.length > 1 ? (
          <Select
            aria-label="Roster"
            value={rosterId ?? ""}
            onChange={(event) => {
              const next = rosterOptions.find((item) => item.id === event.target.value);
              selectRoster(event.target.value);
              setRosterId(event.target.value);
              setRosterName(next?.name ?? "Roster");
            }}
            className="text-xl font-extrabold"
          >
            {rosterOptions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        ) : (
          <h1 className="text-xl font-extrabold" style={{ color: tokens.ink }}>Staff pool</h1>
        )}
        <p className="text-xs" style={{ color: tokens.muted }}>
          Review join requests and manage access for {rosterName}. Bank details are never shown here.
        </p>
      </div>

      {error ? <Banner tone="error">{error}</Banner> : null}
      {notice ? <Banner tone="success">{notice}</Banner> : null}

      <div
        className="rounded-2xl p-4 shadow-sm"
        style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
      >
        <div className="flex items-center gap-2">
          <Search size={16} color={tokens.primary} />
          <div className="text-sm font-bold" style={{ color: tokens.ink }}>
            Find a doctor
          </div>
        </div>
        <p className="mt-0.5 text-xs" style={{ color: tokens.muted }}>
          Search by name or email to see which shifts they worked and how many.
        </p>
        <div className="relative mt-3">
          <TextInput
            type="search"
            value={doctorQuery}
            onChange={(event) => setDoctorQuery(event.target.value)}
            placeholder="e.g. Amina or amina@example.com"
            aria-label="Search doctors"
            style={{ paddingRight: 38 }}
          />
          {doctorQuery ? (
            <button
              type="button"
              onClick={() => setDoctorQuery("")}
              className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg"
              style={{ color: tokens.muted }}
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          ) : null}
        </div>

        {doctorError ? (
          <div className="mt-3">
            <Banner tone="error">{doctorError}</Banner>
          </div>
        ) : null}

        {doctorSearching ? (
          <Spinner label="Searching doctors" />
        ) : doctorQuery.trim().length >= 2 && doctorResults.length === 0 ? (
          <div className="mt-3 text-xs" style={{ color: tokens.muted }}>
            No doctor matches “{doctorQuery.trim()}” on this roster.
          </div>
        ) : null}

        {doctorResults.length > 0 ? (
          <div className="mt-3 flex flex-col gap-2">
            {doctorResults.map((doctor) => (
              <div
                key={doctor.staffId}
                className="rounded-xl p-3"
                style={{ background: tokens.bg, border: `1px solid ${tokens.border}` }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold" style={{ color: tokens.ink }}>
                        {doctor.fullName}
                      </span>
                      {doctor.isPlaceholder ? (
                        <Pill tone="open">Not registered</Pill>
                      ) : null}
                      {doctor.invitePending ? (
                        <Pill tone="blue">Invite pending</Pill>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-xs" style={{ color: tokens.muted }}>
                      {professionLabel(doctor.professionCode)} ·{" "}
                      {doctor.email ?? "No email"}
                      {doctor.phone ? ` · ${doctor.phone}` : ""}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-extrabold" style={{ color: tokens.primary }}>
                      {doctor.shiftCount}
                    </div>
                    <div className="text-[10px]" style={{ color: tokens.muted }}>
                      {doctor.shiftCount === 1 ? "shift" : "shifts"}
                      {doctor.totalPayNgn > 0 ? ` · ${naira(doctor.totalPayNgn)}` : ""}
                    </div>
                  </div>
                </div>

                {doctor.shifts.length > 0 ? (
                  <div className="mt-2 flex flex-col gap-1">
                    {doctor.shifts.map((shift) => (
                      <div
                        key={shift.assignmentId}
                        className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                        style={{ color: tokens.muted }}
                      >
                        <span style={{ color: tokens.ink }}>
                          {shift.unitName} · {longDateLabel(shift.slotDate)}
                        </span>
                        <span>
                          {shift.status.replaceAll("_", " ")} · {naira(shift.payNgn)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-1 text-[11px]" style={{ color: tokens.muted }}>
                    No shifts on this roster yet.
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {invite ? (
        <div className="rounded-2xl p-4 shadow-sm" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-bold" style={{ color: tokens.ink }}>Invite link</div>
              <div className="mt-0.5 text-xs" style={{ color: tokens.muted }}>
                Share this link with eligible staff. Only approved members can claim shifts.
              </div>
            </div>
            <Pill tone={invite.rosterInviteActive ? "filled" : "muted"}>
              {invite.rosterInviteActive ? "Active" : "Closed"}
            </Pill>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" icon={<Copy size={14} />} onClick={() => void copyInvite()}>Copy link</Button>
            <Button size="sm" variant="secondary" loading={busyId === "invite"} onClick={() => void toggleInvite()}>
              {invite.rosterInviteActive ? "Close invite" : "Open invite"}
            </Button>
            <Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} loading={busyId === "invite"} onClick={() => void regenerate()}>
              New link
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex gap-1 rounded-xl p-1" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
        {(["pending", "active", "all"] as Tab[]).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className="flex-1 rounded-lg px-3 py-2 text-xs font-semibold capitalize"
            style={{ background: tab === value ? tokens.primaryTint : "transparent", color: tab === value ? tokens.primary : tokens.muted }}
          >
            {value}
            {value === "pending" && access
              ? ` (${access.entries.filter((entry) => entry.status === "pending").length})`
              : ""}
          </button>
        ))}
      </div>

      {loading && !access ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <Spinner label="Loading staff" />
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <EmptyState icon={<Users size={20} />} title="No staff in this view" body="Share the invite link to bring people onto the roster." />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {entries.map((entry) => {
            const self = entry.staffId === me?.staff.id;
            return (
              <div key={entry.id} className="rounded-2xl p-4 shadow-sm" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold" style={{ color: tokens.ink }}>{entry.fullName}</span>
                      <Pill tone={statusTone(entry.status)}>{entry.status}</Pill>
                      <Pill tone={nyscTone(entry.nyscStatus)}>{nyscStatusLabel(entry.nyscStatus)}</Pill>
                      {entry.roleOnRoster === "roster_admin" ? <Pill tone="admin">Roster admin</Pill> : null}
                      {self ? <Pill tone="muted">You</Pill> : null}
                    </div>
                    <div className="mt-1 text-xs" style={{ color: tokens.muted }}>
                      {professionLabel(entry.professionCode)} · {entry.email ?? "No email"} · requested {relativeTime(entry.requestedAt)}
                    </div>
                    {entry.phone ? (
                      <div className="mt-0.5 text-[11px]" style={{ color: tokens.muted }}>{entry.phone}</div>
                    ) : null}
                  </div>
                  <div className="w-32 shrink-0">
                    <div className="flex items-center justify-between text-[10px]" style={{ color: tokens.muted }}>
                      <span>Profile</span>
                      <span>{entry.completeness.percent}%</span>
                    </div>
                    <div className="mt-1"><Progress percent={entry.completeness.percent} color={entry.completeness.percent === 100 ? tokens.primary : tokens.amber} /></div>
                  </div>
                </div>

                {entry.completeness.missing.length ? (
                  <div className="mt-2 text-[11px]" style={{ color: tokens.muted }}>
                    Missing: {entry.completeness.missing.join(", ")}
                  </div>
                ) : null}

                <div className="mt-3 flex flex-wrap gap-2">
                  {entry.status === "pending" ? (
                    <>
                      <Button size="sm" disabled={self || busyId === entry.staffId} loading={busyId === entry.staffId} onClick={() => void act(entry, "approve")}>Approve</Button>
                      <Button size="sm" variant="ghost" disabled={self || busyId === entry.staffId} onClick={() => void act(entry, "decline")}>Decline</Button>
                    </>
                  ) : null}
                  {entry.status === "active" ? (
                    <>
                      <Button size="sm" variant="secondary" disabled={self || busyId === entry.staffId} onClick={() => void act(entry, "suspend")}>Suspend</Button>
                      {access?.canMakeAdmin ? (
                        entry.roleOnRoster === "roster_admin" ? (
                          <Button size="sm" variant="ghost" disabled={self || busyId === entry.staffId} onClick={() => void act(entry, "remove_admin")}>Remove admin</Button>
                        ) : (
                          <Button size="sm" variant="ghost" icon={<Shield size={13} />} disabled={self || busyId === entry.staffId} onClick={() => void act(entry, "make_admin")}>Make admin</Button>
                        )
                      ) : null}
                    </>
                  ) : null}
                  {entry.status === "suspended" ? (
                    <Button size="sm" variant="secondary" disabled={self || busyId === entry.staffId} onClick={() => void act(entry, "reactivate")}>Reactivate</Button>
                  ) : null}
                  {entry.status === "declined" || entry.status === "removed" ? (
                    <Button size="sm" disabled={self || busyId === entry.staffId} onClick={() => void act(entry, "approve")}>Approve</Button>
                  ) : null}
                  {entry.status !== "removed" ? (
                    <Button size="sm" variant="ghost" disabled={self || busyId === entry.staffId} onClick={() => void act(entry, "remove")}>Remove</Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
