import { useCallback, useEffect, useState } from "react";
import { addMonths, format } from "date-fns";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { ClaimModal } from "../components/ClaimModal";
import { MyShiftModal } from "../components/MyShiftModal";
import { RosterGrid } from "../components/RosterGrid";
import { SlotEditorModal } from "../components/SlotEditorModal";
import { UnitEditorModal } from "../components/UnitEditorModal";
import { Banner, Button, Modal, Select, Spinner } from "../components/ui";
import { useSession } from "../context/SessionContext";
import { api, ApiError } from "../lib/api";
import { naira } from "../lib/format";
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
              .filter((entry) => entry.status === "active")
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

  const bulkMark = async (cells: { unitId: string; date: string }[]) => {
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
            body: { rosterId, unitId, dates },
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

  const removeSlot = (slot: BoardSlot) => {
    if (!window.confirm(`Remove the shift on ${slot.slotDate}?`)) return;
    void run(async () => {
      await api(`/slots/${slot.id}`, { method: "DELETE" });
    });
  };

  const removeUnit = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    void run(async () => {
      await api(`/units/${target.id}`, { method: "DELETE" });
    });
  };

  const slots = board?.slots ?? [];
  const openSlots = slots.filter(
    (slot) =>
      slot.payNgn > 0 &&
      slot.taken < slot.capacity &&
      (mode === "admin" || (!slot.myAssignmentId && !slot.overlapsMine)),
  );
  const openCount = openSlots.length;
  const openSeatCount = openSlots.reduce(
    (sum, slot) => sum + Math.max(0, slot.capacity - slot.taken),
    0,
  );
  const seatCount = slots.reduce((sum, slot) => sum + slot.capacity, 0);
  const myCount = slots.filter((slot) => slot.myAssignmentId).length;
  const totalPay = slots
    .filter((slot) => slot.myAssignmentId)
    .reduce((sum, slot) => sum + slot.payNgn, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
            <h1 className="text-xl font-extrabold" style={{ color: tokens.ink }}>
              {rosterName}
            </h1>
          )}
          <p className="text-xs" style={{ color: tokens.muted }}>
            {mode === "admin"
              ? "Build the board, share targeted shifts and manage staff access."
              : "Tap an open shift to claim it, or select several and claim them together."}
          </p>
        </div>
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
      </div>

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
          <div className="text-lg font-extrabold" style={{ color: tokens.primary }}>{mode === "admin" ? slots.length : myCount}</div>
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
              ? naira(slots.reduce((sum, slot) => sum + slot.payNgn * slot.capacity, 0))
              : naira(totalPay)}
          </div>
        </div>
      </div>

      {error ? <Banner tone="error">{error}</Banner> : null}

      {loading && !board ? (
        <div className="rounded-2xl" style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}>
          <Spinner label="Loading board" />
        </div>
      ) : board ? (
        <RosterGrid
          units={board.units}
          slots={board.slots}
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
