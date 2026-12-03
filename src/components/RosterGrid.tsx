import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  GripVertical,
  ListChecks,
  Minus,
  Pencil,
  Plus,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { dateLabel, isDateKey, naira, shortName } from "../lib/format";
import { boardColumnWidths, canSelectCell, cellDate } from "../lib/grid";
import { tokens } from "../lib/tokens";
import type { BoardSlot, BoardUnit } from "../types";
import { Button, EmptyState, Modal } from "./ui";

/** How long a press must be held before a shift opens (ms). */
const HOLD_MS = 450;
/** Pointer travel allowed before a hold is treated as a scroll instead. */
const HOLD_MOVE_TOLERANCE = 10;

type Cell = {
  unit: BoardUnit;
  date: string;
  slot: BoardSlot | null;
};

type RosterGridProps = {
  units: BoardUnit[];
  slots: BoardSlot[];
  month: string;
  role: "staff" | "admin";
  onCellClick: (unit: BoardUnit, date: string, slot: BoardSlot | null) => void;
  onSeatAdd?: (slot: BoardSlot) => void;
  onSlotRemove?: (slot: BoardSlot) => void;
  onEditUnit?: (unit: BoardUnit) => void;
  onRemoveUnit?: (unit: BoardUnit) => void;
  onBulkMark?: (cells: { unitId: string; date: string }[]) => Promise<void> | void;
  onBulkVacate?: (slotIds: string[]) => Promise<void> | void;
  onBulkClaim?: (slotIds: string[]) => Promise<void> | void;
  onReorderUnits?: (unitIds: string[]) => Promise<void> | void;
  onAddUnit?: () => void;
  busy?: boolean;
  readOnly?: boolean;
  showPay?: boolean;
  showFullNames?: boolean;
};

function monthDates(month: string): string[] {
  const [year, monthNumber] = month.split("-").map(Number);
  const days = new Date(year, monthNumber, 0).getDate();
  return Array.from(
    { length: days },
    (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`,
  );
}

export function RosterGrid({
  units,
  slots,
  month,
  role,
  onCellClick,
  onSeatAdd,
  onSlotRemove,
  onEditUnit,
  onRemoveUnit,
  onBulkMark,
  onBulkVacate,
  onBulkClaim,
  onReorderUnits,
  onAddUnit,
  busy,
  readOnly = false,
  showPay = true,
  showFullNames,
}: RosterGridProps) {
  const fullNames = showFullNames ?? role === "admin";
  const dates = useMemo(() => monthDates(month), [month]);
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => setContainerWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // On phones, size the columns so four units are visible in portrait without
  // rotating. Wider boards keep scrolling horizontally.
  const { compact, dateColWidth, unitColWidth, tableMinWidth } =
    boardColumnWidths(containerWidth, units.length);
  const slotsByCell = useMemo(() => {
    const map = new Map<string, BoardSlot[]>();
    for (const slot of slots) {
      if (!isDateKey(slot.slotDate)) continue;
      const key = `${slot.unitId}|${slot.slotDate}`;
      const list = map.get(key) ?? [];
      list.push(slot);
      map.set(key, list);
    }
    return map;
  }, [slots]);

  const pickSlot = useCallback(
    (key: string): BoardSlot | null => {
      const options = slotsByCell.get(key) ?? [];
      if (role !== "staff") return options[options.length - 1] ?? null;
      return (
        options.find((slot) => slot.myAssignmentId) ??
        options.find(
          (slot) =>
            slot.payNgn > 0 &&
            !slot.myAssignmentId &&
            !slot.overlapsMine &&
            slot.taken < slot.capacity,
        ) ??
        options[0] ??
        null
      );
    },
    [role, slotsByCell],
  );

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectMode, setSelectMode] = useState(false);
  const [pending, setPending] = useState<"create" | "vacate" | "claim" | null>(
    null,
  );
  const [bulkBusy, setBulkBusy] = useState(false);
  const draggingRef = useRef(false);
  const headerScrollRef = useRef<HTMLDivElement>(null);

  // Press-and-hold is what opens a shift. A plain tap does nothing in the
  // normal view: the board is dense, and stray touches were opening dialogs.
  // Only touch devices get this — computers keep single click.
  const [touchDevice, setTouchDevice] = useState(false);
  const holdTimerRef = useRef<number | null>(null);
  const holdOriginRef = useRef<{ x: number; y: number } | null>(null);
  const [holdingKey, setHoldingKey] = useState<string | null>(null);

  const cancelHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdOriginRef.current = null;
    setHoldingKey(null);
  }, []);

  const beginHold = useCallback(
    (cell: Cell) => {
      setHoldingKey(`${cell.unit.id}|${cell.date}`);
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        holdOriginRef.current = null;
        setHoldingKey(null);
        // Haptic tick so the person feels the hold register.
        navigator.vibrate?.(20);
        onCellClick(cell.unit, cell.date, cell.slot);
      }, HOLD_MS);
    },
    [onCellClick],
  );

  useEffect(() => {
    // Never carry a selection across months or between admin/staff boards.
    setSelected(new Set());
    draggingRef.current = false;
    cancelHold();
  }, [month, role, cancelHold]);

  useEffect(() => () => cancelHold(), [cancelHold]);

  const cellFor = useCallback(
    (unit: BoardUnit, date: string): Cell => ({
      unit,
      date,
      slot: pickSlot(`${unit.id}|${date}`),
    }),
    [pickSlot],
  );

  const eligible = (cell: Cell): boolean => {
    if (role === "admin") return true;
    const slot = cell.slot;
    if (!slot) return false;
    if (slot.payNgn <= 0) return false;
    if (slot.myAssignmentId) return false;
    if (slot.overlapsMine) return false;
    if (slot.taken >= slot.capacity) return false;
    return true;
  };

  // Anything a staff member can open: a shift to claim, or their own shift to
  // look at and release. Admins can open every cell.
  const openable = (cell: Cell): boolean =>
    !readOnly &&
    (role === "admin" || Boolean(cell.slot?.myAssignmentId) || eligible(cell));

  // One shift per date: rows are days, and two units on the same day usually
  // overlap in time, so only one cell per row can ever be part of a selection.
  const rowTaken = (date: string): boolean => {
    for (const key of selected) {
      if (cellDate(key) === date) return true;
    }
    return false;
  };

  const selectable = (cell: Cell): boolean =>
    canSelectCell(
      { unitId: cell.unit.id, date: cell.date },
      selected,
      role === "admin" ? true : eligible(cell),
    );

  // Touch devices require a hold to open a shift; computers keep single click.
  const staffMustHold = role === "staff" && touchDevice && !readOnly;

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setTouchDevice(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const onUp = () => {
      draggingRef.current = false;
      cancelHold();
    };
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [cancelHold]);

  const toggleSelected = (key: string) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const start = (
    event: ReactPointerEvent<HTMLDivElement>,
    cell: Cell,
  ) => {
    if (busy || event.button !== 0) return;
    if (readOnly) return;

    if (selectMode) {
      // Multi-select stays tap-based so drag-to-select keeps working.
      if (!selectable(cell)) return;
      draggingRef.current = true;
      toggleSelected(`${cell.unit.id}|${cell.date}`);
      return;
    }

    if (!openable(cell)) return;

    if (staffMustHold) {
      // Staff on a touch device press and hold — a bare tap must not open
      // anything. On a computer the old single click still applies.
      cancelHold();
      holdOriginRef.current = { x: event.clientX, y: event.clientY };
      beginHold(cell);
      return;
    }

    onCellClick(cell.unit, cell.date, cell.slot);
  };

  // Moving the pointer while held means the person is scrolling, not holding.
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = holdOriginRef.current;
    if (holdTimerRef.current === null || !origin) return;
    if (
      Math.abs(event.clientX - origin.x) > HOLD_MOVE_TOLERANCE ||
      Math.abs(event.clientY - origin.y) > HOLD_MOVE_TOLERANCE
    ) {
      cancelHold();
    }
  };

  const enter = (cell: Cell) => {
    if (!selectMode || !draggingRef.current || busy) return;
    if (!selectable(cell)) return;
    const key = `${cell.unit.id}|${cell.date}`;
    setSelected((previous) => {
      if (previous.has(key)) return previous;
      const next = new Set(previous);
      next.add(key);
      return next;
    });
  };

  const clearSelection = () => {
    setSelected(new Set());
    draggingRef.current = false;
  };

  const toggleSelectMode = () => {
    clearSelection();
    setPending(null);
    setSelectMode((previous) => !previous);
  };

  const [dragUnitId, setDragUnitId] = useState<string | null>(null);
  const [dragOverUnitId, setDragOverUnitId] = useState<string | null>(null);

  const moveUnit = (unitId: string, delta: number) => {
    if (busy || !onReorderUnits) return;
    const from = units.findIndex((unit) => unit.id === unitId);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= units.length) return;
    const next = [...units];
    [next[from], next[to]] = [next[to], next[from]];
    void onReorderUnits(next.map((unit) => unit.id));
  };

  const dropUnit = (targetId: string) => {
    const sourceId = dragUnitId;
    setDragUnitId(null);
    setDragOverUnitId(null);
    if (!sourceId || sourceId === targetId || busy || !onReorderUnits) return;
    const from = units.findIndex((unit) => unit.id === sourceId);
    const to = units.findIndex((unit) => unit.id === targetId);
    if (from < 0 || to < 0) return;
    const next = [...units];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    void onReorderUnits(next.map((unit) => unit.id));
  };

  const columnKeys = (unit: BoardUnit) =>
    dates
      .filter((date) => selectable(cellFor(unit, date)))
      .map((date) => `${unit.id}|${date}`);

  const selectColumn = (unit: BoardUnit) => {
    const keys = columnKeys(unit);
    if (keys.length === 0) return;
    setSelected((previous) => {
      const allSelected = keys.every((key) => previous.has(key));
      const next = new Set(previous);
      for (const key of keys) {
        if (allSelected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  };

  const columnFullySelected = (unit: BoardUnit) => {
    const keys = columnKeys(unit);
    return keys.length > 0 && keys.every((key) => selected.has(key));
  };

  const selectedCells = useMemo(() => {
    const result: Cell[] = [];
    for (const key of selected) {
      const [unitId, date] = key.split("|");
      const unit = units.find((item) => item.id === unitId);
      if (unit) result.push(cellFor(unit, date));
    }
    return result;
  }, [selected, units, cellFor]);

  const vacantCells = selectedCells.filter(
    (cell) => cell.slot && cell.slot.taken > 0,
  );
  const emptyCells = selectedCells.filter((cell) => !cell.slot);
  const claimCells = selectedCells.filter(
    (cell) => cell.slot && eligible(cell),
  );
  const releasedSeats = vacantCells.reduce(
    (sum, cell) => sum + (cell.slot?.taken ?? 0),
    0,
  );

  const confirmPending = async () => {
    if (!pending) return;
    setBulkBusy(true);
    try {
      if (pending === "vacate") {
        await onBulkVacate?.(
          vacantCells.map((cell) => (cell.slot as BoardSlot).id),
        );
      } else if (pending === "create") {
        await onBulkMark?.(
          emptyCells.map((cell) => ({
            unitId: cell.unit.id,
            date: cell.date,
          })),
        );
      } else {
        await onBulkClaim?.(
          claimCells.map((cell) => (cell.slot as BoardSlot).id),
        );
      }
      clearSelection();
      setPending(null);
    } catch {
      // Close the dialog so the page-level error banner is visible. Keep the
      // selection so the admin can retry without rebuilding it.
      setPending(null);
    } finally {
      setBulkBusy(false);
    }
  };

  const visual = (cell: Cell) => {
    const slot = cell.slot;
    if (!slot) {
      return {
        bg: tokens.staffed,
        border: tokens.border,
        color: tokens.staffedText,
        label: role === "admin" ? "\u2014" : "",
        cursor: role === "admin" ? "pointer" : "default",
        icon: null as ReactNode,
      };
    }

    // Check if any claimant needs reconfirmation
    const hasPendingReconfirm = (slot.claimants ?? []).some(
      (c) => c.status === "pending_reconfirmation",
    );

    if (role === "staff" && slot.myAssignmentId) {
      const pending = slot.myStatus === "pending_reconfirmation";
      return {
        bg: pending ? tokens.amberTint : tokens.mineTint,
        border: pending ? tokens.amberBorder : tokens.mine,
        color: pending ? tokens.amberInk : tokens.mine,
        label: pending
          ? "Reconfirm"
          : slot.taken > 1
            ? `You + ${slot.taken - 1} more`
            : "You",
        cursor: "pointer",
        icon: pending ? <Clock size={11} /> : <Check size={11} />,
      };
    }

    // Show reconfirmation indicator for admin or for other doctors' shifts
    if (hasPendingReconfirm) {
      const pendingNames = slot.claimants
        ?.filter((c) => c.status === "pending_reconfirmation")
        .map((c) => (fullNames ? c.fullName : shortName(c.fullName)))
        .join(", ") ?? "Reconfirm";
      return {
        bg: tokens.amberTint,
        border: tokens.amberBorder,
        color: tokens.amberInk,
        label: fullNames ? "Reconfirm" : pendingNames,
        cursor: "pointer",
        icon: <Clock size={11} />,
      };
    }

    if (role === "staff" && slot.overlapsMine) {
      return {
        bg: tokens.staffed,
        border: tokens.border,
        color: tokens.staffedText,
        label: "Overlaps your shift",
        cursor: "default",
        icon: null,
      };
    }

    const full = slot.taken >= slot.capacity;
    const targeted = slot.visibility === "targeted";
    const payPending = slot.payNgn <= 0;

    if (payPending) {
      return {
        bg: tokens.amberTint,
        border: tokens.amberBorder,
        color: tokens.amberInk,
        label: role === "admin" ? "Set pay" : "Pay pending",
        cursor: role === "admin" ? "pointer" : "default",
        icon: targeted ? <Zap size={11} /> : null,
      };
    }

    if (full) {
      const rawName = (slot.claimants?.[0]?.fullName ?? "").trim();
      const name = fullNames ? rawName : shortName(rawName);
      return {
        bg: tokens.primaryTint,
        border: tokens.primary,
        color: tokens.primary,
        label: name
          ? slot.taken > 1
            ? `${name} +${slot.taken - 1}`
            : name
          : slot.capacity > 1
            ? `Filled (${slot.taken}/${slot.capacity})`
            : "Filled",
        cursor: role === "admin" ? "pointer" : "default",
        icon: targeted ? <Zap size={11} /> : <Check size={11} />,
      };
    }

    const targetList =
      role === "admin" && slot.targetNames?.length
        ? slot.targetNames.map((n) => n.trim()).filter(Boolean)
        : [];
    const seatedRaw =
      slot.taken > 0 ? (slot.claimants?.[0]?.fullName ?? "").trim() : "";
    const seatedName = fullNames ? seatedRaw : shortName(seatedRaw);
    return {
      bg: tokens.amberTint,
      border: tokens.amberBorder,
      color: tokens.amberInk,
      label:
        targetList.length > 0
          ? targetList.length > 1
            ? `Only ${targetList[0]} +${targetList.length - 1}`
            : `Only ${targetList[0]}`
          : seatedName
            ? `${seatedName} ${slot.taken}/${slot.capacity}`
            : slot.capacity > 1
              ? `Needs cover (${slot.taken}/${slot.capacity})`
              : "Needs cover",
      cursor: readOnly ? "default" : "pointer",
      icon: targeted ? <Zap size={11} /> : null,
    };
  };

  if (units.length === 0) {
    return (
      <div
        className="overflow-hidden rounded-2xl"
        style={{ background: tokens.surface, border: `1px solid ${tokens.border}` }}
      >
        <div
          className="flex items-center justify-between px-5 py-4"
          style={{ background: tokens.primaryDark }}
        >
          <div className="font-bold text-white">Month board</div>
          {role === "admin" ? (
            <Button variant="amber" size="sm" icon={<Plus size={13} />} onClick={onAddUnit}>
              Add unit
            </Button>
          ) : null}
        </div>
        <EmptyState
          icon={<CalendarDays size={20} />}
          title="No units on this board yet"
          body={
            role === "admin"
              ? "Add a unit to start building the roster."
              : "A roster admin will set up the units and shifts soon."
          }
        />
      </div>
    );
  }

  const headerRow = (
    <thead>
      <tr>
        <th
          style={{
            position: "sticky",
            left: 0,
            zIndex: 3,
            background: tokens.surface,
            minWidth: dateColWidth,
            textAlign: "left",
            padding: compact ? "8px 4px" : "10px 10px",
            fontSize: compact ? 10 : 11,
            color: tokens.muted,
            borderBottom: `1px solid ${tokens.border}`,
          }}
        >
          Date
        </th>
        {units.map((unit, index) => {
          const isDropTarget = dragOverUnitId === unit.id;
          return (
            <th
              key={unit.id}
              onDragOver={
                role === "admin"
                  ? (event) => {
                      event.preventDefault();
                      setDragOverUnitId(unit.id);
                    }
                  : undefined
              }
              onDragLeave={
                role === "admin"
                  ? () =>
                      setDragOverUnitId((current) =>
                        current === unit.id ? null : current,
                      )
                  : undefined
              }
              onDrop={
                role === "admin"
                  ? (event) => {
                      event.preventDefault();
                      dropUnit(unit.id);
                    }
                  : undefined
              }
              style={{
                minWidth: unitColWidth,
                padding: compact ? "6px 4px" : "8px 8px",
                textAlign: "left",
                borderBottom: `1px solid ${tokens.border}`,
                borderTop: `2px solid ${
                  isDropTarget ? tokens.primary : "transparent"
                }`,
                verticalAlign: "top",
                background: isDropTarget ? tokens.primaryTint : undefined,
              }}
            >
              <div className="flex flex-col gap-1">
                <div
                  className="truncate text-xs font-bold"
                  style={{ color: tokens.ink }}
                  title={unit.name}
                >
                  {unit.name}
                </div>
                <div
                  className="truncate text-[10px] font-normal"
                  style={{ color: tokens.muted }}
                >
                  {unit.durationLabel}
                </div>
                {showPay ? (
                  <div
                    className="truncate text-[10px] font-semibold"
                    style={{
                      color:
                        unit.defaultPayNgn > 0 ? tokens.primary : tokens.amberInk,
                    }}
                  >
                    {unit.defaultPayNgn > 0
                      ? naira(unit.defaultPayNgn)
                      : "Pay not set"}
                  </div>
                ) : null}
                {role === "admin" ? (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <span
                      draggable={!busy}
                      title={`Drag ${unit.name} to reorder`}
                      onDragStart={() => setDragUnitId(unit.id)}
                      onDragEnd={() => {
                        setDragUnitId(null);
                        setDragOverUnitId(null);
                      }}
                      style={{
                        color: tokens.muted,
                        cursor: busy ? "not-allowed" : "grab",
                        display: "inline-flex",
                      }}
                    >
                      <GripVertical size={12} />
                    </span>
                    <button
                      type="button"
                      title={`Move ${unit.name} left`}
                      disabled={index === 0 || busy}
                      onClick={() => moveUnit(unit.id, -1)}
                      className="rounded p-0.5 disabled:opacity-30"
                      style={{ color: tokens.muted }}
                    >
                      <ChevronLeft size={12} />
                    </button>
                    <button
                      type="button"
                      title={`Move ${unit.name} right`}
                      disabled={index === units.length - 1 || busy}
                      onClick={() => moveUnit(unit.id, 1)}
                      className="rounded p-0.5 disabled:opacity-30"
                      style={{ color: tokens.muted }}
                    >
                      <ChevronRight size={12} />
                    </button>
                    {selectMode ? (
                      <button
                        type="button"
                        title={`Select all ${unit.name} cells`}
                        onClick={() => selectColumn(unit)}
                        className="rounded px-1 text-[10px] font-bold"
                        style={{
                          color: columnFullySelected(unit)
                            ? tokens.blue
                            : tokens.muted,
                        }}
                      >
                        {columnFullySelected(unit) ? "None" : "All"}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      title={`Edit ${unit.name}`}
                      onClick={() => onEditUnit?.(unit)}
                      className="rounded p-0.5"
                      style={{ color: tokens.muted }}
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      title={`Remove ${unit.name}`}
                      onClick={() => onRemoveUnit?.(unit)}
                      className="rounded p-0.5"
                      style={{ color: tokens.muted }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ) : null}
              </div>
            </th>
          );
        })}
      </tr>
    </thead>
  );

  return (
    <>
      {selectMode && selected.size > 0 ? (
        <div
          className="fixed left-1/2 top-3 z-50 w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 rounded-xl px-4 py-3 shadow-lg"
          style={{ background: tokens.ink }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">
              {selected.size} {selected.size === 1 ? "cell" : "cells"} selected
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={clearSelection}
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-white/80"
              >
                <X size={13} /> Clear
              </button>
              {role === "admin" ? (
                <>
                  {vacantCells.length > 0 ? (
                    <Button
                      size="sm"
                      variant="danger"
                      icon={<X size={13} />}
                      onClick={() => setPending("vacate")}
                    >
                      Make {vacantCells.length} vacant
                    </Button>
                  ) : null}
                  {emptyCells.length > 0 ? (
                    <Button
                      size="sm"
                      variant="amber"
                      icon={<Plus size={13} />}
                      onClick={() => setPending("create")}
                    >
                      Add {emptyCells.length}{" "}
                      {emptyCells.length === 1 ? "shift" : "shifts"}
                    </Button>
                  ) : null}
                  {vacantCells.length === 0 && emptyCells.length === 0 ? (
                    <span className="text-[11px] font-semibold text-white/70">
                      Already vacant
                    </span>
                  ) : null}
                </>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Check size={13} />}
                  onClick={() => setPending("claim")}
                >
                  Claim {claimCells.length}{" "}
                  {claimCells.length === 1 ? "shift" : "shifts"}
                </Button>
              )}
            </div>
          </div>
        </div>
      ) : null}
      <div
        ref={containerRef}
        className="rounded-2xl shadow-sm"
        style={{
          background: tokens.surface,
          border: `1px solid ${tokens.border}`,
          overflow: "clip",
        }}
      >
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5"
        style={{ background: tokens.primaryDark }}
      >
        <div>
          <div className="text-sm font-bold text-white">Month board</div>
          <div className="text-[11px] text-white/70">
            {readOnly
              ? "View shifts and vacancies for the selected month."
              : role === "admin"
                ? selectMode
                  ? "Tap shifts to select them — one per day. Then make them vacant or add shifts in one go."
                  : "Tap a shift to edit it. Use Select shifts to make several vacant at once."
                : selectMode
                  ? "Tap open shifts to select them — one per day — then claim them together."
                  : staffMustHold
                    ? "Press and hold an open shift to claim it. Use Select to pick several at once."
                    : "Tap an open shift to claim it. Use Select to pick several at once."}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!readOnly ? (
            <Button
              size="sm"
              variant={selectMode ? "amber" : "secondary"}
              icon={selectMode ? <X size={13} /> : <ListChecks size={13} />}
              onClick={toggleSelectMode}
            >
              {selectMode
                ? "Done selecting"
                : role === "admin"
                  ? "Select shifts"
                  : "Select"}
            </Button>
          ) : null}
          {role === "admin" && !readOnly ? (
            <Button
              variant="amber"
              size="sm"
              icon={<Plus size={13} />}
              onClick={onAddUnit}
            >
              Add unit
            </Button>
          ) : null}
        </div>
      </div>

      <div
        ref={headerScrollRef}
        className="thin-scrollbar"
        style={{
          position: "sticky",
          top: "var(--app-header-height, 0px)",
          zIndex: 20,
          overflowX: "hidden",
          background: tokens.surface,
        }}
      >
        <table
          style={{
            borderCollapse: "separate",
            borderSpacing: 0,
            width: "100%",
            minWidth: tableMinWidth,
            tableLayout: "fixed",
          }}
        >
          <colgroup>
            <col style={{ width: dateColWidth }} />
            {units.map((unit) => <col key={unit.id} style={{ width: unitColWidth }} />)}
          </colgroup>
          {headerRow}
        </table>
      </div>
      <div
        className="thin-scrollbar overflow-x-auto"
        onScroll={(event) => {
          if (headerScrollRef.current) {
            headerScrollRef.current.scrollLeft = event.currentTarget.scrollLeft;
          }
        }}
      >
        <table
          style={{
            borderCollapse: "separate",
            borderSpacing: 0,
            width: "100%",
            minWidth: tableMinWidth,
            tableLayout: "fixed",
          }}
        >
          <colgroup>
            <col style={{ width: dateColWidth }} />
            {units.map((unit) => <col key={unit.id} style={{ width: unitColWidth }} />)}
          </colgroup>
          <tbody>
            {dates.map((date) => {
              const day = new Date(`${date}T12:00:00`).getDay();
              const weekend = day === 0 || day === 6;
              return (
                <tr key={date}>
                  <td
                    style={{
                      position: "sticky",
                      left: 0,
                      zIndex: 2,
                      background: weekend ? "#F1F2F8" : tokens.surface,
                      padding: compact ? "5px 4px" : "5px 10px",
                      fontSize: compact ? 10 : 11,
                      fontWeight: 700,
                      color: tokens.ink,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      borderTop: `1px solid ${tokens.border}`,
                    }}
                  >
                    {dateLabel(date)}
                  </td>
                  {units.map((unit) => {
                    const cell = cellFor(unit, date);
                    const key = `${unit.id}|${date}`;
                    const isSelected = selected.has(key);
                    const isHolding = holdingKey === key;
                    const view = visual(cell);
                    return (
                      <td
                        key={key}
                        style={{
                          padding: 3,
                          borderTop: `1px solid ${tokens.border}`,
                          background: weekend ? "#F8F9FC" : tokens.surface,
                        }}
                      >
                        <div
                          role="button"
                          tabIndex={0}
                          onPointerDown={(event) => start(event, cell)}
                          onPointerMove={move}
                          onPointerLeave={cancelHold}
                          onPointerEnter={() => enter(cell)}
                          onContextMenu={(event) => {
                            // Long press must not raise the browser menu.
                            if (staffMustHold && !selectMode)
                              event.preventDefault();
                          }}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              if (selectMode) {
                                if (selectable(cell)) toggleSelected(key);
                              } else if (openable(cell)) {
                                onCellClick(unit, date, cell.slot);
                              }
                            }
                          }}
                          title={
                            isHolding
                              ? "Keep holding to open this shift"
                              : selectMode && !isSelected && !selectable(cell)
                                ? rowTaken(cell.date)
                                  ? "One shift per day: you already picked a shift on this day"
                                  : "This shift cannot be selected"
                                : role === "staff" &&
                                    cell.slot?.myAssignmentId &&
                                    !selectMode
                                  ? staffMustHold
                                    ? "Your shift — press and hold to open it"
                                    : "Your shift — click to open it"
                                  : cell.slot?.claimants?.length
                                    ? cell.slot.claimants
                                        .map((item) => item.fullName)
                                        .join(", ")
                                    : staffMustHold && !selectMode
                                      ? "Press and hold to open"
                                      : undefined
                          }
                          className="relative flex h-12 select-none items-center justify-center rounded-lg px-1.5 text-center text-[10px] font-bold leading-tight"
                          style={{
                            transform: isHolding ? "scale(0.96)" : undefined,
                            boxShadow: isHolding
                              ? `0 0 0 2px ${tokens.primary}`
                              : undefined,
                            background: view.bg,
                            border: `${isSelected ? 2 : 1}px solid ${isSelected ? tokens.selectRing : view.border}`,
                            color: view.color,
                            opacity:
                              selectMode && !isSelected && !selectable(cell)
                                ? 0.45
                                : 1,
                            cursor: selectMode
                              ? selectable(cell)
                                ? "pointer"
                                : "not-allowed"
                              : view.cursor,
                            touchAction: "manipulation",
                            // Stop iOS long-press text selection / callout.
                            WebkitUserSelect: "none",
                            WebkitTouchCallout: "none",
                          }}
                        >
                          {view.icon ? (
                            <span className="absolute left-1 top-1">{view.icon}</span>
                          ) : null}
                          {isHolding ? (
                            <span
                              aria-hidden
                              className="hold-fill absolute bottom-1 left-1.5 right-1.5 h-1 rounded-full"
                              style={{ background: tokens.primary }}
                            />
                          ) : null}
                          <span className="line-clamp-2">{view.label}</span>
                          {role === "admin" && cell.slot && !selectMode ? (
                            <>
                              {cell.slot.taken === 0 ? (
                                <button
                                  type="button"
                                  title="Remove this shift"
                                  onPointerDown={(event) => event.stopPropagation()}
                                  onKeyDown={(event) => event.stopPropagation()}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    onSlotRemove?.(cell.slot as BoardSlot);
                                  }}
                                  className="absolute bottom-0.5 left-0.5 flex h-4 w-4 items-center justify-center rounded-full"
                                  style={{ background: tokens.dangerTint, color: tokens.danger }}
                                >
                                  <Minus size={9} />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                title="Add a seat"
                                onPointerDown={(event) => event.stopPropagation()}
                                onKeyDown={(event) => event.stopPropagation()}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  onSeatAdd?.(cell.slot as BoardSlot);
                                }}
                                className="absolute bottom-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full"
                                style={{ background: tokens.ink, color: "#fff" }}
                              >
                                <Plus size={9} />
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3 px-4 pb-4 pt-3 text-[10px]" style={{ color: tokens.muted }}>
        <span className="flex items-center gap-1.5">
          <span style={{ width: 11, height: 11, background: tokens.staffed, border: `1px solid ${tokens.border}`, borderRadius: 3, display: "inline-block" }} />
          {role === "admin" ? "No shift" : "Regular / hidden"}
        </span>
        <span className="flex items-center gap-1.5">
          <span style={{ width: 11, height: 11, background: tokens.amberTint, border: `1px solid ${tokens.amberBorder}`, borderRadius: 3, display: "inline-block" }} />
          Needs cover
        </span>
        <span className="flex items-center gap-1.5">
          <Clock size={11} color={tokens.amberInk} /> Needs reconfirm
        </span>
        <span className="flex items-center gap-1.5">
          <span style={{ width: 11, height: 11, background: tokens.primaryTint, border: `1px solid ${tokens.primary}`, borderRadius: 3, display: "inline-block" }} />
          Filled
        </span>
        <span className="flex items-center gap-1.5">
          <span style={{ width: 11, height: 11, background: tokens.mineTint, border: `1px solid ${tokens.mine}`, borderRadius: 3, display: "inline-block" }} />
          Yours
        </span>
        <span className="flex items-center gap-1.5">
          <Zap size={11} color={tokens.amberInk} fill={tokens.amber} /> Targeted
        </span>
      </div>
      </div>

      <Modal
        open={pending !== null}
        onClose={() => setPending(null)}
        title={
          pending === "vacate"
            ? "Make shifts vacant?"
            : pending === "create"
              ? "Add shifts?"
              : "Claim shifts?"
        }
        subtitle={
          pending === "vacate"
            ? `${vacantCells.length} ${vacantCells.length === 1 ? "shift" : "shifts"} · ${releasedSeats} ${releasedSeats === 1 ? "claim" : "claims"}`
            : pending === "create"
              ? `${emptyCells.length} ${emptyCells.length === 1 ? "shift" : "shifts"}`
              : `${claimCells.length} ${claimCells.length === 1 ? "shift" : "shifts"}`
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button
              variant={pending === "vacate" ? "danger" : "primary"}
              loading={bulkBusy}
              onClick={() => void confirmPending()}
            >
              {pending === "vacate"
                ? "Make vacant"
                : pending === "create"
                  ? "Add shifts"
                  : "Claim shifts"}
            </Button>
          </>
        }
      >
        {pending === "vacate" ? (
          <div className="flex flex-col gap-2 text-sm" style={{ color: tokens.muted }}>
            <p>
              This releases {releasedSeats}{" "}
              {releasedSeats === 1 ? "active claim" : "active claims"} across{" "}
              {vacantCells.length}{" "}
              {vacantCells.length === 1 ? "shift" : "shifts"}.
            </p>
            <p>
              Each affected person is notified in the app and by email. The
              shifts reopen for claims immediately.
            </p>
          </div>
        ) : pending === "create" ? (
          <div className="flex flex-col gap-2 text-sm" style={{ color: tokens.muted }}>
            <p>
              This adds {emptyCells.length}{" "}
              {emptyCells.length === 1 ? "shift" : "shifts"} to the selected
              empty cells.
            </p>
            <p>Each shift uses its unit&apos;s default start time, duration and pay.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2 text-sm" style={{ color: tokens.muted }}>
            <p>
              You are about to claim {claimCells.length}{" "}
              {claimCells.length === 1 ? "shift" : "shifts"} in one go.
            </p>
            <p>
              Each claim reserves a seat. You can cancel from{" "}
              <strong>Your shifts</strong> before the cut-off.
            </p>
            <p>
              All selected shifts are claimed together. If one is no longer
              available, none are claimed.
            </p>
          </div>
        )}
      </Modal>
    </>
  );
}
