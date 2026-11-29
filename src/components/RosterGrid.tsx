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
  Clock,
  Minus,
  Pencil,
  Plus,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { dateLabel, isDateKey, naira } from "../lib/format";
import { tokens } from "../lib/tokens";
import type { BoardSlot, BoardUnit } from "../types";
import { Button, EmptyState } from "./ui";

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
  onAddUnit?: () => void;
  busy?: boolean;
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
  onAddUnit,
  busy,
}: RosterGridProps) {
  const dates = useMemo(() => monthDates(month), [month]);
  const tableMinWidth = 86 + units.length * 122;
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
  const [dragging, setDragging] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const selectedRef = useRef(selected);
  const draggingRef = useRef(dragging);
  const headerScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  useEffect(() => {
    draggingRef.current = dragging;
  }, [dragging]);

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

  useEffect(() => {
    if (!dragging) return;
    const onUp = () => {
      if (!draggingRef.current) return;
      setDragging(false);
      const current = selectedRef.current;
      if (current.size === 1) {
        const key = [...current][0];
        const [unitId, date] = key.split("|");
        const unit = units.find((item) => item.id === unitId);
        if (unit) {
          setSelected(new Set());
          onCellClick(unit, date, pickSlot(key));
        }
      }
    };
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [dragging, onCellClick, pickSlot, units]);

  const start = (
    event: ReactPointerEvent<HTMLDivElement>,
    cell: Cell,
  ) => {
    if (busy || event.button !== 0) return;
    if (!eligible(cell)) return;
    if (role === "staff") {
      onCellClick(cell.unit, cell.date, cell.slot);
      return;
    }
    const key = `${cell.unit.id}|${cell.date}`;
    draggingRef.current = true;
    setDragging(true);
    setSelected(new Set([key]));
  };

  const enter = (cell: Cell) => {
    if (role === "staff" || !dragging || busy) return;
    if (!eligible(cell)) return;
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
    setDragging(false);
  };

  const columnKeys = (unit: BoardUnit) =>
    dates
      .filter((date) => eligible(cellFor(unit, date)))
      .map((date) => `${unit.id}|${date}`);

  const selectColumn = (unit: BoardUnit) => {
    const keys = columnKeys(unit);
    if (keys.length === 0) return;
    setDragging(false);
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

  const confirmBulk = async () => {
    if (selectedCells.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkMark?.(
        selectedCells.map((cell) => ({
          unitId: cell.unit.id,
          date: cell.date,
        })),
      );
      clearSelection();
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
      const firstName = slot.claimants?.[0]?.fullName.trim().split(/\s+/)[0];
      return {
        bg: tokens.primaryTint,
        border: tokens.primary,
        color: tokens.primary,
        label: firstName
          ? slot.taken > 1
            ? `${firstName} +${slot.taken - 1}`
            : firstName
          : slot.capacity > 1
            ? `Filled (${slot.taken}/${slot.capacity})`
            : "Filled",
        cursor: role === "admin" ? "pointer" : "default",
        icon: targeted ? <Zap size={11} /> : <Check size={11} />,
      };
    }

    const targetName =
      role === "admin" && slot.targetNames?.length
        ? slot.targetNames.join(", ")
        : null;
    return {
      bg: tokens.amberTint,
      border: tokens.amberBorder,
      color: tokens.amberInk,
      label: targetName
        ? `Only ${targetName.split(" ")[0]}`
        : slot.capacity > 1
          ? `Needs cover (${slot.taken}/${slot.capacity})`
          : "Needs cover",
      cursor: "pointer",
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
            minWidth: 86,
            textAlign: "left",
            padding: "10px 10px",
            fontSize: 11,
            color: tokens.muted,
            borderBottom: `1px solid ${tokens.border}`,
          }}
        >
          Date
        </th>
        {units.map((unit) => (
          <th
            key={unit.id}
            style={{
              minWidth: 122,
              padding: "8px 8px",
              textAlign: "left",
              borderBottom: `1px solid ${tokens.border}`,
              verticalAlign: "top",
            }}
          >
            <div className="flex items-start justify-between gap-1">
              <div className="min-w-0">
                <div className="truncate text-xs font-bold" style={{ color: tokens.ink }}>
                  {unit.name}
                </div>
                <div className="text-[10px] font-normal" style={{ color: tokens.muted }}>
                  {unit.durationLabel}
                </div>
                <div className="text-[10px] font-semibold" style={{ color: unit.defaultPayNgn > 0 ? tokens.primary : tokens.amberInk }}>
                  {unit.defaultPayNgn > 0 ? naira(unit.defaultPayNgn) : "Pay not set"}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {role === "admin" ? (
                  <button
                    type="button"
                    title={`Select all ${unit.name} cells`}
                    onClick={() => selectColumn(unit)}
                    className="rounded px-1 text-[10px] font-bold"
                    style={{ color: columnFullySelected(unit) ? tokens.blue : tokens.muted }}
                  >
                    {columnFullySelected(unit) ? "None" : "All"}
                  </button>
                ) : null}
                {role === "admin" ? (
                  <>
                    <button
                      type="button"
                      title={`Edit ${unit.name}`}
                      onClick={() => onEditUnit?.(unit)}
                      style={{ color: tokens.muted }}
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      type="button"
                      title={`Remove ${unit.name}`}
                      onClick={() => onRemoveUnit?.(unit)}
                      style={{ color: tokens.muted }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          </th>
        ))}
      </tr>
    </thead>
  );

  return (
    <>
      {role === "admin" && selected.size > 1 ? (
        <div
          className="fixed left-1/2 top-3 z-50 w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 rounded-xl px-4 py-3 shadow-lg"
          style={{ background: tokens.ink }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-white">
              {selected.size} cells selected
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={clearSelection}
                className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-white/80"
              >
                <X size={13} /> Cancel
              </button>
              <Button
                size="sm"
                variant={role === "admin" ? "amber" : "primary"}
                loading={bulkBusy}
                icon={<Check size={13} />}
                onClick={confirmBulk}
              >
                {role === "admin" ? "Mark as needing cover" : "Claim selected"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
      <div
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
            {role === "admin"
              ? "Tap a cell to edit. Drag across cells to mark cover in bulk."
              : "Tap one open shift at a time to claim it."}
          </div>
        </div>
        {role === "admin" ? (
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
            <col style={{ width: 86 }} />
            {units.map((unit) => <col key={unit.id} style={{ width: 122 }} />)}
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
            <col style={{ width: 86 }} />
            {units.map((unit) => <col key={unit.id} style={{ width: 122 }} />)}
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
                      padding: "5px 10px",
                      fontSize: 11,
                      fontWeight: 700,
                      color: tokens.ink,
                      whiteSpace: "nowrap",
                      borderTop: `1px solid ${tokens.border}`,
                    }}
                  >
                    {dateLabel(date)}
                  </td>
                  {units.map((unit) => {
                    const cell = cellFor(unit, date);
                    const key = `${unit.id}|${date}`;
                    const isSelected = selected.has(key);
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
                          onPointerEnter={() => enter(cell)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              if (eligible(cell)) onCellClick(unit, date, cell.slot);
                            }
                          }}
                          title={
                            cell.slot?.claimants?.length
                              ? cell.slot.claimants.map((item) => item.fullName).join(", ")
                              : undefined
                          }
                          className="relative flex h-12 select-none items-center justify-center rounded-lg px-1.5 text-center text-[10px] font-bold leading-tight"
                          style={{
                            background: view.bg,
                            border: `${isSelected ? 2 : 1}px solid ${isSelected ? tokens.selectRing : view.border}`,
                            color: view.color,
                            cursor: view.cursor,
                            touchAction: "manipulation",
                          }}
                        >
                          {view.icon ? (
                            <span className="absolute left-1 top-1">{view.icon}</span>
                          ) : null}
                          <span className="line-clamp-2">{view.label}</span>
                          {role === "admin" && cell.slot ? (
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
    </>
  );
}
