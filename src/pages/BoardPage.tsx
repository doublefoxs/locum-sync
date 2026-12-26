import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addMonths, format } from "date-fns";
import { ChevronLeft, ChevronRight, Download, Trash2, X } from "lucide-react";
import { ClaimModal } from "../components/ClaimModal";
import { MyShiftModal } from "../components/MyShiftModal";
import { RosterGrid } from "../components/RosterGrid";
import { SlotEditorModal } from "../components/SlotEditorModal";
import { UnitEditorModal } from "../components/UnitEditorModal";
import { Banner, Button, Modal, Select, Spinner } from "../components/ui";
import { useSession } from "../context/SessionContext";
import { api, ApiError } from "../lib/api";
import { naira } from "../lib/format";
import { downloadCsv, openPrintWindow, toCsv } from "../lib/export";
import { tokens } from "../lib/tokens";
import type {
  AccessResponse,
  BoardResponse,
  BoardSlot,
  BoardUnit,
  RosterListResponse,
} from "../types";

type EditorState = {
  mode: "create" | "edit";
  unit: BoardUnit;
  date: string;
  slot: BoardSlot | null;
};

export function BoardPage({ mode }: { mode: "staff" | "admin" }) {
  const { refresh, selectedRosterId, selectRoster } = useSession();
  const [rosterId, setRosterId] = useState<string | null>(null);
  const [rosterName, setRosterName] = useState("Roster");
  const [rosterOptions, setRosterOptions] = useState<
    RosterListResponse["rosters"]
  >([]);
  const [month, setMonth] = useState(() => format(new Date(), "yyyy-MM"));
  const [board, setBoard] = useState<BoardResponse | null>(null);
  const [members, setMembers] = useState<{ staffId: string; fullName: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [editor, setEditor] = useState<EditorState | null>(null);
  const [unitEditor, setUnitEditor] = useState<{
    mode: "create" | "edit";
    unit: BoardUnit | null;
  } | null>(null);
  const [claim, setClaim] = useState<{ slot: BoardSlot; unit: BoardUnit } | null>(null);
  const [claimError, setClaimError] = useState("");
  const [myShift, setMyShift] = useState<{ slot: BoardSlot; unit: BoardUnit } | null>(null);
  const [myShiftError, setMyShiftError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<BoardUnit | null>(null);
  const [doctorFilter, setDoctorFilter] = useState<string | null>(null); // null = all, staffId = specific doctor
  const [doctorSearch, setDoctorSearch] = useState("");
  const [doctorDropdownOpen, setDoctorDropdownOpen] = useState(false);
  const doctorFilterRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (doctorFilterRef.current && !doctorFilterRef.current.contains(e.target as Node)) {
        setDoctorDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  // Extract all unique doctors from board slots (claimants)
  const allDoctors = useMemo((): { staffId: string; fullName: string }[] => {
    if (!board) return [];
    const seen = new Map<string, string>();
    for (const slot of board.slots) {
      for (const claimant of slot.claimants ?? []) {
        if (!seen.has(claimant.staffId)) {
          seen.set(claimant.staffId, claimant.fullName);
        }
      }
    }
    // Also include roster members who might not have shifts yet
    for (const member of members) {
      if (!seen.has(member.staffId)) {
        seen.set(member.staffId, member.fullName);
      }
    }
    return Array.from(seen.entries())
      .map(([staffId, fullName]) => ({ staffId, fullName }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [board, members]);

  const filteredDoctors = useMemo(() => {
    const q = doctorSearch.trim().toLowerCase();
    if (!q) return allDoctors;
    return allDoctors.filter((d) => d.fullName.toLowerCase().includes(q));
  }, [allDoctors, doctorSearch]);

  // Filter slots based on selected doctor
  const filteredSlots = useMemo((): BoardSlot[] => {
    if (!board || !doctorFilter || doctorFilter === "all") return board?.slots ?? [];
    return board.slots.filter((slot) =>
      (slot.claimants ?? []).some((c) => c.staffId === doctorFilter),
    );
  }, [board, doctorFilter]);

  // Compute doctor summary when a specific doctor is selected
  const doctorSummary = useMemo(() => {
    if (!board || !doctorFilter || doctorFilter === "all") return null;
    const slots = filteredSlots;
    let shiftCount = 0;
    let totalPay = 0;
    let bookedCount = 0;
    let pendingReconfirmCount = 0;
    let checkedInCount = 0;
    let completedCount = 0;
    let noShowCount = 0;

    for (const slot of slots) {
      const claimant = slot.claimants?.find((c) => c.staffId === doctorFilter);
      if (!claimant) continue;
      shiftCount += 1;
      totalPay += slot.payNgn;
      switch (claimant.status) {
        case "booked":
          bookedCount += 1;
          break;
        case "pending_reconfirmation":
          pendingReconfirmCount += 1;
          break;
        case "checked_in":
          checkedInCount += 1;
          break;
        case "completed":
          completedCount += 1;
          break;
        case "no_show":
          noShowCount += 1;
          break;
      }
    }

    return {
      shiftCount,
      totalPay,
      statusBreakdown: {
        booked: bookedCount,
        pendingReconfirmation: pendingReconfirmCount,
        checkedIn: checkedInCount,
        completed: completedCount,
        noShow: noShowCount,
      },
    };
  }, [board, doctorFilter, filteredSlots]);

  useEffect(() => {
    const choose = async () => {
      try {
        const list = await api<RosterListResponse>("/rosters");
        const options = list.rosters.filter((item) =>
          mode === "admin" ? item.canManage : item.status === "active",
        );
        const chosen =
          options.find((item) => item.id === selectedRosterId) ??
          options[0] ??
          list.rosters[0] ??
          null;
        setRosterOptions(list.rosters);
        setRosterId(chosen?.id ?? null);
        setRosterName(chosen?.name ?? "Roster");
        if (chosen && chosen.id !== selectedRosterId) selectRoster(chosen.id);
        if (!chosen) {
          setError(
            mode === "admin"
              ? "No roster is available for this admin account."
              : "You do not have an active roster yet.",
          );
          setLoading(false);
        }
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not load rosters.");
        setLoading(false);
      }
    };
    void choose();
  }, [mode, selectedRosterId, selectRoster]);

  const load = useCallback(async (): Promise<BoardResponse | null> => {
    if (!rosterId) return null;
    setLoading(true);
    setError("");
    try {
      const boardRequest = api<BoardResponse>(
        `/rosters/${rosterId}/board?month=${encodeURIComponent(month)}`,
      );
      // Start the admin's access request alongside the board request so it
      // doesn't wait for the board query to finish first.
      const accessRequest =
        mode === "admin"
          ? api<AccessResponse>(`/rosters/${rosterId}/access`).catch(
              (err: unknown) =>
                err instanceof ApiError
                  ? err
                  : new ApiError("Could not load roster access.", 500),
            )
          : null;
      const [next, access] = await Promise.all([
        boardRequest,
        accessRequest ?? Promise.resolve(null),
      ]);
      setBoard(next);
      if (mode === "admin" && next.canManage) {
        if (access instanceof ApiError) throw access;
        if (access) {
          setMembers(
            access.entries
              .filter(
                (entry) =>
                  entry.status === "active" && entry.roleOnRoster === "member",
              )
              .map((entry) => ({ staffId: entry.staffId, fullName: entry.fullName })),
          );
        }
      }
      return next;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not load the board.");
      return null;
    } finally {
      setLoading(false);
    }
  }, [rosterId, month, mode]);

  useEffect(() => {
    void load();
  }, [load]);

  const shiftMonth = (delta: number) => {
    setMonth(format(addMonths(new Date(`${month}-01T12:00:00`), delta), "yyyy-MM"));
  };

  const run = async (
    action: () => Promise<void>,
    options?: { rethrow?: boolean },
  ) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await load();
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not complete that action.");
      if (options?.rethrow) throw err;
    } finally {
      setBusy(false);
    }
  };

  const confirmClaim = () => {
    if (!claim) return;
    setClaimError("");
    setBusy(true);
    void (async () => {
      try {
        await api(`/slots/${claim.slot.id}/claim`, { method: "POST" });
        setClaim(null);
        await load();
        await refresh();
      } catch (err) {
        setClaimError(err instanceof ApiError ? err.message : "Could not claim this shift.");
      } finally {
        setBusy(false);
      }
    })();
  };

  // Doctor releasing their own shift. The API enforces the 48-hour notice
  // window; anything inside it comes back as NOTICE_TOO_SHORT with the
  // "speak with your roster admin" message.
  const releaseShift = () => {
    if (!myShift?.slot.myAssignmentId) return;
    setMyShiftError("");
    setBusy(true);
    void (async () => {
      try {
        await api(`/assignments/${myShift.slot.myAssignmentId}/cancel`, {
          method: "POST",
        });
        setMyShift(null);
        await load();
        await refresh();
      } catch (err) {
        setMyShiftError(
          err instanceof ApiError
            ? err.message
            : "Could not release this shift.",
        );
      } finally {
        setBusy(false);
      }
    })();
  };

  const bulkMark = async (
    cells: { unitId: string; date: string }[],
    options?: { audience?: "all" | "selected"; targetStaffIds?: string[] },
  ) => {
    if (!rosterId || cells.length === 0) return;
    await run(
      async () => {
        const grouped = new Map<string, string[]>();
        for (const cell of cells) {
          const dates = grouped.get(cell.unitId) ?? [];
          dates.push(cell.date);
          grouped.set(cell.unitId, dates);
        }
        for (const [unitId, dates] of grouped) {
          await api("/slots/bulk", {
            method: "POST",
            body: {
              rosterId,
              unitId,
              dates,
              ...(options?.audience
                ? {
                    audience: options.audience,
                    targetStaffIds:
                      options.audience === "selected"
                        ? options.targetStaffIds ?? []
                        : undefined,
                  }
                : {}),
            },
          });
        }
      },
      { rethrow: true },
    );
  };

  const bulkVacate = async (slotIds: string[]) => {
    if (slotIds.length === 0) return;
    await run(
      async () => {
        await api("/slots/vacate", {
          method: "POST",
          body: { slotIds },
        });
      },
      { rethrow: true },
    );
  };

  const bulkRemove = async (slotIds: string[]) => {
    if (slotIds.length === 0) return;
    await run(
      async () => {
        await api("/slots/bulk-remove", {
          method: "POST",
          body: { slotIds },
        });
      },
      { rethrow: true },
    );
  };

  const bulkRestore = async (slotIds: string[]) => {
    if (slotIds.length === 0) return;
    await run(
      async () => {
        await api("/slots/restore", {
          method: "POST",
          body: { slotIds },
        });
      },
      { rethrow: true },
    );
  };

  const bulkPublish = async (
    slotIds: string[],
    audience: "all" | "selected",
    targetStaffIds?: string[],
  ) => {
    if (slotIds.length === 0) return;
    await run(
      async () => {
        await api("/slots/publish", {
          method: "POST",
          body: {
            slotIds,
            audience,
            targetStaffIds:
              audience === "selected" ? targetStaffIds ?? [] : undefined,
          },
        });
      },
      { rethrow: true },
    );
  };

  const bulkClaim = async (slotIds: string[]) => {
    if (slotIds.length === 0) return;
    await run(
      async () => {
        await api("/claims/bulk", {
          method: "POST",
          body: { slotIds },
        });
      },
      { rethrow: true },
    );
  };

  const reorderUnits = async (unitIds: string[]) => {
    if (!rosterId || unitIds.length === 0) return;
    await run(
      async () => {
        await api(`/rosters/${rosterId}/units/reorder`, {
          method: "POST",
          body: { unitIds },
        });
      },
      { rethrow: true },
    );
  };

  const addSeat = (slot: BoardSlot) => {
    void run(async () => {
      await api(`/slots/${slot.id}/seats`, { method: "POST", body: { delta: 1 } });
    });
  };

  const removeSlot = (slot: BoardSlot): boolean => {
    if (!window.confirm(`Remove the shift on ${slot.slotDate}?`)) return false;
    void run(async () => {
      await api(`/slots/${slot.id}`, { method: "DELETE" });
    });
    return true;
  };

  const removeUnit = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    void run(async () => {
      await api(`/units/${target.id}`, { method: "DELETE" });
    });
  };

  // Use filtered slots when a doctor is selected, otherwise all slots
  const displaySlots = doctorFilter && doctorFilter !== "all" ? filteredSlots : board?.slots ?? [];
  const openSlots = displaySlots.filter(
    (slot) =>
      !slot.isDraft &&
      slot.payNgn > 0 &&
      slot.taken < slot.capacity &&
      (mode === "admin" || (!slot.myAssignmentId && !slot.overlapsMine)),
  );
  const openCount = openSlots.length;
  const openSeatCount = openSlots.reduce(
    (sum, slot) => sum + Math.max(0, slot.capacity - slot.taken),
    0,
  );
  const seatCount = displaySlots.reduce((sum, slot) => sum + slot.capacity, 0);
  const myCount = displaySlots.filter((slot) => slot.myAssignmentId).length;
  const totalPay = displaySlots
    .filter((slot) => slot.myAssignmentId)
    .reduce((sum, slot) => sum + slot.payNgn, 0);
  const openPay = displaySlots
    .filter((slot) => !slot.isDraft)
    .reduce((sum, slot) => sum + slot.payNgn * slot.capacity, 0);

  const exportRotaCsv = () => {
    if (!board) return;
    const header = [
      "Date",
      "Unit",
      "Status",
      "Doctor(s)",
      "Seats taken",
      "Capacity",
      "Pay (NGN)",
      "Start",
      "End",
      "Visibility",
      "Draft",
      "Needs reconfirmation",
      "Added manually",
    ];
    const rows: Array<Array<unknown>> = [header];
    const slotMap = new Map<string, BoardSlot[]>();
    for (const slot of displaySlots) {
      const key = `${slot.unitId}|${slot.slotDate}`;
      const list = slotMap.get(key) ?? [];
      list.push(slot);
      slotMap.set(key, list);
    }
    const units = board.units;
    const [y, m] = month.split("-").map(Number);
    const days = new Date(y, m, 0).getDate();
    for (let d = 1; d <= days; d++) {
      const date = `${month}-${String(d).padStart(2, "0")}`;
      for (const unit of units) {
        const cellSlots = slotMap.get(`${unit.id}|${date}`) ?? [];
        if (cellSlots.length === 0) {
          rows.push([date, unit.name, "No shift", "", "", "", unit.defaultPayNgn || "", "", "", "", "No", "No", "No"]);
          continue;
        }
        for (const slot of cellSlots) {
          const status = slot.isDraft
            ? "Draft"
            : slot.taken >= slot.capacity
              ? "Taken"
              : "Needs cover";
          const doctors = (slot.claimants ?? []).map((c) => c.fullName).join("; ");
          const needsReconfirm = (slot.claimants ?? []).some(
            (c) => c.status === "pending_reconfirmation",
          );
          const manual = (slot.claimants ?? []).some((c) => c.isPlaceholder);
          rows.push([
            date,
            unit.name,
            status,
            doctors,
            slot.taken,
            slot.capacity,
            slot.payNgn,
            slot.startAt,
            slot.endAt,
            slot.visibility === "targeted" ? "Targeted (early access)" : "All doctors",
            slot.isDraft ? "Yes" : "No",
            needsReconfirm ? "Yes" : "No",
            manual ? "Yes" : "No",
          ]);
        }
      }
    }
    const suffix = doctorFilter ? "-filtered" : "";
    downloadCsv(`rota-${rosterName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-${month}${suffix}.csv`, toCsv(rows));
  };

  const exportRotaPdf = () => {
    if (!board) return;
    const units = board.units;
    const slotMap = new Map<string, BoardSlot[]>();
    for (const slot of displaySlots) {
      const key = `${slot.unitId}|${slot.slotDate}`;
      const list = slotMap.get(key) ?? [];
      list.push(slot);
      slotMap.set(key, list);
    }
    const [y, m] = month.split("-").map(Number);
    const days = new Date(y, m, 0).getDate();
    const esc = (v: unknown) =>
      String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    const cellStyle = (slot: BoardSlot | null) => {
      if (!slot) return "background:#EEF0F6;color:#7C8499;";
      if (slot.isDraft) return "background:#F6F6FA;color:#47515B;border:1px dashed #7C8499;";
      const hasPending = (slot.claimants ?? []).some((c) => c.status === "pending_reconfirmation");
      if (hasPending) return "background:#FFF6E5;color:#8A5200;";
      if (slot.taken >= slot.capacity) return "background:#ECEEFA;color:#2E3A8C;font-weight:700;";
      return "background:#FFF6E5;color:#8A5200;";
    };
    const cellLabel = (slot: BoardSlot | null) => {
      if (!slot) return "—";
      if (slot.isDraft) return "Draft";
      const names = (slot.claimants ?? []).map((c) => c.fullName).filter(Boolean);
      const pending = (slot.claimants ?? []).some((c) => c.status === "pending_reconfirmation");
      const name = names.join(", ");
      if (pending) return `Reconfirm: ${name || "Unassigned"}`;
      if (slot.taken >= slot.capacity) return name || "Filled";
      if (slot.taken > 0) return `${name} (${slot.taken}/${slot.capacity})`;
      if (slot.visibility === "targeted") {
        const targets = (slot.targetNames ?? []).filter(Boolean).join(", ");
        return targets ? `Early access: ${targets}` : "Early access";
      }
      return "Needs cover";
    };
    const rowsHtml = Array.from({ length: days }, (_, i) => {
      const date = `${month}-${String(i + 1).padStart(2, "0")}`;
      const cells = units
        .map((unit) => {
          const list = slotMap.get(`${unit.id}|${date}`) ?? [];
          const slot = list[list.length - 1] ?? null;
          return `<td style="${cellStyle(slot)}">${esc(cellLabel(slot))}</td>`;
        })
        .join("");
      return `<tr><td class="date">${esc(date)}</td>${cells}</tr>`;
    }).join("");
    const headerCells = units
      .map((u) => `<th>${esc(u.name)}<div style="font-size:9px;font-weight:400;opacity:.85;">${esc(u.durationLabel)}</div></th>`)
      .join("");
    const filterLabel = doctorFilter
      ? ` · Doctor filter: ${esc(allDoctors.find((d) => d.staffId === doctorFilter)?.fullName ?? "Selected doctor")}`
      : "";
    openPrintWindow(
      `Rota ${rosterName} ${month}`,
      `
      <h1>${esc(rosterName)} — Rota</h1>
      <p class="meta">${esc(month)}${filterLabel} · Exported ${esc(new Date().toLocaleString())}</p>
      <div class="legend">
        <span><span class="swatch" style="background:#FFF6E5;border-color:#F2CE85;"></span>Needs cover / reconfirm</span>
        <span><span class="swatch" style="background:#ECEEFA;border-color:#2E3A8C;"></span>Taken / filled</span>
        <span><span class="swatch" style="background:#F6F6FA;border-color:#7C8499;border-style:dashed;"></span>Draft</span>
        <span><span class="swatch" style="background:#EEF0F6;border-color:#E2E4EE;"></span>No shift</span>
      </div>
      <table>
        <thead><tr><th class="date">Date</th>${headerCells}</tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      `,
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <label className="text-[11px] font-semibold mb-1 block" style={{ color: tokens.muted }}>
            Roster
          </label>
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
            <h1 className="text-xl font-extrabold" style={{ color: tokens.ink }}>
              {rosterName}
            </h1>
          )}
        </div>
        {allDoctors.length > 0 && (
          <div className="relative w-full sm:w-[22rem] sm:max-w-[45%]" ref={doctorFilterRef}>
            <label className="text-[11px] font-semibold mb-1 block" style={{ color: tokens.muted }}>
              Search doctor
            </label>
            <div className="relative">
              <input
                type="text"
                value={doctorFilter ? (allDoctors.find((d) => d.staffId === doctorFilter)?.fullName ?? doctorSearch) : doctorSearch}
                onChange={(e) => {
                  setDoctorSearch(e.target.value);
                  setDoctorFilter(null);
                  setDoctorDropdownOpen(true);
                }}
                onFocus={() => setDoctorDropdownOpen(true)}
                placeholder="Search by name"
                title={doctorFilter ? (allDoctors.find((d) => d.staffId === doctorFilter)?.fullName ?? doctorSearch) : doctorSearch}
                className="w-full rounded-xl px-3 py-2 text-sm outline-none pr-10"
                style={{
                  background: tokens.surface,
                  border: `1px solid ${tokens.border}`,
                  color: tokens.ink,
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                }}
              />
              {doctorFilter && (
                <button
                  type="button"
                  onClick={() => { setDoctorFilter(null); setDoctorSearch(""); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded"
                  style={{ color: tokens.muted }}
                  aria-label="Clear filter"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            {doctorDropdownOpen && (
              <div
                className="absolute z-20 mt-1 w-full rounded-xl shadow-lg overflow-hidden"
                style={{ background: tokens.surface, border: `1px solid ${tokens.border}`, maxHeight: 240, overflowY: "auto" }}
              >
                {filteredDoctors.map((doc) => (
                  <button
                    key={doc.staffId}
                    type="button"
                    className="w-full text-left px-3 py-2 text-sm hover:bg-black/5"
                    style={{ color: doctorFilter === doc.staffId ? tokens.primary : tokens.ink, fontWeight: doctorFilter === doc.staffId ? 700 : 400 }}
                    onClick={() => { setDoctorFilter(doc.staffId); setDoctorSearch(""); setDoctorDropdownOpen(false); }}
                  >
                    {doc.fullName}
                  </button>
                ))}
                {filteredDoctors.length === 0 && (
                  <div className="px-3 py-2 text-xs" style={{ color: tokens.muted }}>No doctors found</div>
                )}
              </div>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl p-1" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
            <button type="button" onClick={() => shiftMonth(-1)} className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ color: tokens.muted }} aria-label="Previous month">
              <ChevronLeft size={16} />
            </button>
            <div className="min-w-28 text-center text-xs font-bold" style={{ color: tokens.ink }}>
              {format(new Date(`${month}-01T12:00:00`), "MMMM yyyy")}
            </div>
            <button type="button" onClick={() => shiftMonth(1)} className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ color: tokens.muted }} aria-label="Next month">
              <ChevronRight size={16} />
            </button>
          </div>
          {mode === "admin" ? (
            <>
              <Button variant="secondary" size="sm" icon={<Download size={13} />} onClick={exportRotaCsv} disabled={!board}>
                Export CSV
              </Button>
              <Button variant="secondary" size="sm" icon={<Download size={13} />} onClick={exportRotaPdf} disabled={!board}>
                Export PDF
              </Button>
            </>
          ) : null}
        </div>
      </div>
      <p className="text-xs -mt-2" style={{ color: tokens.muted }}>
        {mode === "admin"
          ? "Build the board, draft and publish shifts to everyone or selected doctors first, and manage staff access."
          : "Tap an open shift to claim it, or select several and claim them together."}
      </p>

      <div className={`grid gap-2 ${mode === "admin" ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" : "grid-cols-3"}`}>
        <div className="rounded-xl px-3 py-2.5" style={{ background: tokens.amberTint, border: `1px solid ${tokens.amberBorder}` }}>
          <div className="text-[10px] font-semibold" style={{ color: tokens.amberInk }}>Open shifts</div>
          <div className="text-lg font-extrabold" style={{ color: tokens.amberInk }}>{openCount}</div>
        </div>
        {mode === "admin" ? (
          <div className="rounded-xl px-3 py-2.5" style={{ background: tokens.amberTint, border: `1px solid ${tokens.amberBorder}` }}>
            <div className="text-[10px] font-semibold" style={{ color: tokens.amberInk }}>Open seats</div>
            <div className="text-lg font-extrabold" style={{ color: tokens.amberInk }}>{openSeatCount}</div>
          </div>
        ) : null}
        <div className="rounded-xl px-3 py-2.5" style={{ background: tokens.primaryTint, border: `1px solid ${tokens.primary}33` }}>
          <div className="text-[10px] font-semibold" style={{ color: tokens.primary }}>{mode === "admin" ? "Shifts scheduled" : "Your claims"}</div>
          <div className="text-lg font-extrabold" style={{ color: tokens.primary }}>{mode === "admin" ? displaySlots.length : myCount}</div>
        </div>
        {mode === "admin" ? (
          <div className="rounded-xl px-3 py-2.5" style={{ background: tokens.primaryTint, border: `1px solid ${tokens.primary}33` }}>
            <div className="text-[10px] font-semibold" style={{ color: tokens.primary }}>Seats scheduled</div>
            <div className="text-lg font-extrabold" style={{ color: tokens.primary }}>{seatCount}</div>
          </div>
        ) : null}
        <div className="rounded-xl px-3 py-2.5" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <div className="text-[10px] font-semibold" style={{ color: tokens.muted }}>{mode === "admin" ? "Open pay" : "Your month pay"}</div>
          <div className="truncate text-sm font-extrabold" style={{ color: tokens.ink }}>
            {mode === "admin"
              ? naira(openPay)
              : naira(totalPay)}
          </div>
        </div>
      </div>

      {error ? <Banner tone="error">{error}</Banner> : null}

      {doctorSummary && (
        <div
          className="rounded-2xl p-4 shadow-sm"
          style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
        >
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <div className="text-sm font-bold" style={{ color: tokens.ink }}>
                {allDoctors.find((d) => d.staffId === doctorFilter)?.fullName}
              </div>
              <div className="text-xs" style={{ color: tokens.muted }}>
                {doctorSummary.shiftCount} {doctorSummary.shiftCount === 1 ? "shift" : "shifts"} · {naira(doctorSummary.totalPay)} total
              </div>
            </div>
            <Button variant="ghost" size="sm" icon={<X size={12} />} onClick={() => setDoctorFilter(null)}>
              Clear filter
            </Button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center">
            <div className="rounded-xl p-3" style={{ background: tokens.primaryTint, border: `1px solid ${tokens.primary}33` }}>
              <div className="text-[10px] font-semibold" style={{ color: tokens.primary }}>Booked</div>
              <div className="text-lg font-extrabold" style={{ color: tokens.primary }}>{doctorSummary.statusBreakdown.booked}</div>
            </div>
            <div className="rounded-xl p-3" style={{ background: tokens.amberTint, border: `1px solid ${tokens.amberBorder}` }}>
              <div className="text-[10px] font-semibold" style={{ color: tokens.amberInk }}>Reconfirm</div>
              <div className="text-lg font-extrabold" style={{ color: tokens.amberInk }}>{doctorSummary.statusBreakdown.pendingReconfirmation}</div>
            </div>
            <div className="rounded-xl p-3" style={{ background: tokens.successTint, border: `1px solid ${tokens.successBorder}` }}>
              <div className="text-[10px] font-semibold" style={{ color: tokens.success }}>Checked in</div>
              <div className="text-lg font-extrabold" style={{ color: tokens.success }}>{doctorSummary.statusBreakdown.checkedIn}</div>
            </div>
            <div className="rounded-xl p-3" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
              <div className="text-[10px] font-semibold" style={{ color: tokens.muted }}>Completed</div>
              <div className="text-lg font-extrabold" style={{ color: tokens.ink }}>{doctorSummary.statusBreakdown.completed}</div>
            </div>
            <div className="rounded-xl p-3" style={{ background: tokens.dangerTint, border: `1px solid ${tokens.dangerBorder}` }}>
              <div className="text-[10px] font-semibold" style={{ color: tokens.danger }}>No show</div>
              <div className="text-lg font-extrabold" style={{ color: tokens.danger }}>{doctorSummary.statusBreakdown.noShow}</div>
            </div>
          </div>
        </div>
      )}

      {loading && !board ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <Spinner label="Loading board" />
        </div>
      ) : board ? (
        <RosterGrid
          units={board.units}
          slots={displaySlots}
          month={month}
          role={mode}
          busy={busy}
          onCellClick={(unit, date, slot) => {
            if (mode === "admin") {
              setEditor({ mode: slot ? "edit" : "create", unit, date, slot });
            } else if (slot?.myAssignmentId) {
              // Their own shift: open it to inspect or release it.
              setMyShiftError("");
              setMyShift({ slot, unit });
            } else if (slot) {
              setClaimError("");
              setClaim({ slot, unit });
            }
          }}
          onSeatAdd={mode === "admin" ? addSeat : undefined}
          onSlotRemove={mode === "admin" ? removeSlot : undefined}
          onEditUnit={mode === "admin" ? (unit) => setUnitEditor({ mode: "edit", unit }) : undefined}
          onRemoveUnit={mode === "admin" ? setDeleteTarget : undefined}
          onBulkMark={mode === "admin" ? bulkMark : undefined}
          onBulkVacate={mode === "admin" ? bulkVacate : undefined}
          onBulkRemove={mode === "admin" ? bulkRemove : undefined}
          onBulkRestore={mode === "admin" ? bulkRestore : undefined}
          onBulkPublish={mode === "admin" ? bulkPublish : undefined}
          members={mode === "admin" ? members : undefined}
          onBulkClaim={mode === "staff" ? bulkClaim : undefined}
          onReorderUnits={mode === "admin" ? reorderUnits : undefined}
          onAddUnit={mode === "admin" ? () => setUnitEditor({ mode: "create", unit: null }) : undefined}
        />
      ) : null}

      {claim ? (
        <ClaimModal
          slot={claim.slot}
          unit={claim.unit}
          rosterName={board?.roster.name ?? rosterName}
          timezone={board?.roster.timezone ?? "Africa/Lagos"}
          busy={busy}
          error={claimError}
          onConfirm={confirmClaim}
          onClose={() => setClaim(null)}
        />
      ) : null}

      {myShift && board ? (
        <MyShiftModal
          slot={myShift.slot}
          unit={myShift.unit}
          rosterName={board.roster.name}
          myStaffId={board.me.staffId}
          timezone={board.roster.timezone}
          busy={busy}
          error={myShiftError}
          onRelease={releaseShift}
          onClose={() => setMyShift(null)}
        />
      ) : null}

      {editor && rosterId ? (
        <SlotEditorModal
          open
          mode={editor.mode}
          unit={editor.unit}
          date={editor.date}
          slot={editor.slot}
          timezone={board?.roster.timezone ?? "Africa/Lagos"}
          members={members}
          onClose={() => setEditor(null)}
          onRemove={() => {
            if (editor.slot && editor.slot.taken === 0 && removeSlot(editor.slot)) {
              setEditor(null);
            }
          }}
          onSaved={async () => {
            const next = await load();
            await refresh();
            if (editor.slot && next) {
              const updated = next.slots.find((slot) => slot.id === editor.slot?.id);
              if (updated) {
                setEditor((current) =>
                  current ? { ...current, slot: updated } : current,
                );
              }
            }
          }}
        />
      ) : null}

      {unitEditor && rosterId ? (
        <UnitEditorModal
          open
          mode={unitEditor.mode}
          rosterId={rosterId}
          unit={unitEditor.unit}
          nextPosition={(board?.units.length ?? 0) + 1}
          onClose={() => setUnitEditor(null)}
          onSaved={() => void load()}
        />
      ) : null}

      {deleteTarget ? (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          title="Remove unit"
          subtitle={deleteTarget.name}
          footer={
            <>
              <Button variant="ghost" onClick={() => setDeleteTarget(null)}>Cancel</Button>
              <Button variant="danger" icon={<Trash2 size={14} />} onClick={removeUnit}>Remove unit</Button>
            </>
          }
        >
          <p className="text-sm" style={{ color: tokens.muted }}>
            This archives the unit and cancels its unclaimed shifts. Shifts already claimed are kept.
          </p>
        </Modal>
      ) : null}
    </div>
  );
}
