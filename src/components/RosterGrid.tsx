import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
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
  RotateCcw,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { dateLabel, isDateKey, naira, shortName } from "../lib/format";
import {
  boardColumnWidths,
  boardFilterCounts,
  canSelectCell,
  cellDate,
  matchesBoardFilter,
  type BoardStatusFilter,
} from "../lib/grid";
import { tokens } from "../lib/tokens";
import type { BoardSlot, BoardUnit } from "../types";
import { Button, EmptyState, Modal } from "./ui";

/** How long a press must be held before a shift opens (ms). */
const HOLD_MS = 450;
/** Pointer travel allowed before a hold is treated as a scroll instead. */
const HOLD_MOVE_TOLERANCE = 10;

const STATUS_FILTERS: { value: BoardStatusFilter; label: string; adminOnly?: boolean }[] = [
  { value: "all", label: "All" },
  { value: "draft", label: "Drafts", adminOnly: true },
  { value: "need_cover", label: "Need cover" },
  { value: "taken", label: "Taken" },
  { value: "targeted", label: "Targeted", adminOnly: true },
  { value: "needs_reconfirm", label: "Needs reconfirm" },
  { value: "manual", label: "Added manually", adminOnly: true },
];

const STATUS_FILTER_STYLES: Record<
  BoardStatusFilter,
  { active: CSSProperties; dot: CSSProperties | null }
> = {
  all: {
    active: {
      background: tokens.ink,
      color: "#fff",
      border: `1px solid ${tokens.ink}`,
    },
    dot: null,
  },
  draft: {
    active: {
      background: tokens.bg,
      color: tokens.ink,
      border: `1px solid ${tokens.muted}`,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 999,
      border: `1.5px dashed ${tokens.muted}`,
      display: "inline-block",
    },
  },
  need_cover: {
    active: {
      background: tokens.amberTint,
      color: tokens.amberInk,
      border: `1px solid ${tokens.amber}`,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 999,
      background: tokens.amber,
      display: "inline-block",
    },
  },
  taken: {
    active: {
      background: tokens.primaryTint,
      color: tokens.primary,
      border: `1px solid ${tokens.primary}`,
    },
    dot: {
      width: 8,
      height: 8,
      borderRadius: 999,
      background: tokens.primary,
      display: "inline-block",
    },
  },
  targeted: {
    active: {
      background: tokens.amberTint,
      color: tokens.amberInk,
      border: `1px solid ${tokens.amber}`,
    },
    dot: null,
  },
  needs_reconfirm: {
    active: {
      background: tokens.amberTint,
      color: tokens.amberInk,
      border: `1px solid ${tokens.amberBorder}`,
    },
    dot: null,
  },
  manual: {
    active: {
      background: tokens.blueTint,
      color: tokens.blue,
      border: `1px solid ${tokens.blue}`,
    },
    dot: null,
  },
};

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
  onBulkMark?: (
    cells: { unitId: string; date: string }[],
    options?: { audience?: "all" | "selected"; targetStaffIds?: string[] },
  ) => Promise<void> | void;
  onBulkVacate?: (slotIds: string[]) => Promise<void> | void;
  onBulkRemove?: (slotIds: string[]) => Promise<void> | void;
  onBulkRestore?: (slotIds: string[]) => Promise<void> | void;
  onBulkPublish?: (
    slotIds: string[],
    audience: "all" | "selected",
    targetStaffIds?: string[],
  ) => Promise<void> | void;
  onBulkClaim?: (slotIds: string[]) => Promise<void> | void;
  onReorderUnits?: (unitIds: string[]) => Promise<void> | void;
  onAddUnit?: () => void;
  members?: { staffId: string; fullName: string }[];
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
  onBulkRemove,
  onBulkRestore,
  onBulkPublish,
  onBulkClaim,
  onReorderUnits,
  onAddUnit,
  members = [],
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
  // Admin board filter: show only drafts, shifts needing cover, or shifts that
  // are fully taken. The staff/desk boards ignore it.
  const [statusFilter, setStatusFilter] = useState<BoardStatusFilter>("all");
  const [pending, setPending] = useState<
    "create" | "vacate" | "remove" | "claim" | null
  >(null);
  const [bulkAction, setBulkAction] = useState<"primary" | "draft" | null>(null);
  const bulkBusy = bulkAction !== null;
  // Audience for bulk-adding empty cells: drafts, or publish straight away to
  // everyone / selected doctors first.
  const [bulkAudience, setBulkAudience] = useState<"all" | "selected">("all");
  const [bulkTargetIds, setBulkTargetIds] = useState<string[]>([]);
  // Slots from the latest bulk "make vacant" that can still be put back.
  const [undoVacate, setUndoVacate] = useState<{
    slotIds: string[];
    count: number;
  } | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  // Publish dialog: draft shifts to an audience, or live targeted shifts to all.
  const [publishPrompt, setPublishPrompt] = useState<{
    mode: "draft" | "open-all";
    slotIds: string[];
  } | null>(null);
  const [publishAudience, setPublishAudience] = useState<"all" | "selected">("all");
  const [publishTargetIds, setPublishTargetIds] = useState<string[]>([]);
  const [publishBusy, setPublishBusy] = useState(false);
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
    // Never carry a selection, filter, dialog or undo offer across months or
    // between admin/staff boards.
    setSelected(new Set());
    setStatusFilter("all");
    setPending(null);
    setUndoVacate(null);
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

  const canFilterStatus = !readOnly;
  const statusFilterOptions = STATUS_FILTERS.filter(
    (option) => role === "admin" || !option.adminOnly,
  );
  const activeStatusFilter: BoardStatusFilter =
    canFilterStatus &&
    statusFilterOptions.some((option) => option.value === statusFilter)
      ? statusFilter
      : "all";
  const filterCounts = useMemo(() => boardFilterCounts(slots), [slots]);
  // Hidden cells stay in the grid shape but are completely inert: they are not
  // empty cells, so an admin cannot add a shift on top of a filtered-out one.
  const matchesFilter = (cell: Cell): boolean =>
    matchesBoardFilter(cell.slot, activeStatusFilter);

  const eligible = (cell: Cell): boolean => {
    if (!matchesFilter(cell)) return false;
    if (role === "admin") return true;
    const slot = cell.slot;
    if (!slot) return false;
    if (slot.isDraft) return false;
    if (slot.payNgn <= 0) return false;
    if (slot.myAssignmentId) return false;
    if (slot.overlapsMine) return false;
    if (slot.taken >= slot.capacity) return false;
    return true;
  };

  // Anything a staff member can open: a shift to claim, or their own shift to
  // look at and release. Admins can open every matching cell.
  const openable = (cell: Cell): boolean => {
    if (readOnly || !matchesFilter(cell)) return false;
    return (
      role === "admin" || Boolean(cell.slot?.myAssignmentId) || eligible(cell)
    );
  };

  // Doctors pick one shift per date because two units on the same day usually
  // overlap in time. Admins can select freely across both rows and columns.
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
      eligible(cell),
      role === "admin",
    );

  // Touch devices require a press-and-hold to open a cell; computers keep
  // single click. This applies to doctors and admins alike so a stray tap on a
  // phone never opens an editor or claim dialog.
  const holdToOpen = touchDevice && !readOnly;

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

    if (holdToOpen) {
      // On a touch device press and hold to open — a bare tap must not open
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

  const applyStatusFilter = (next: BoardStatusFilter) => {
    if (next === statusFilter) return;
    setStatusFilter(next);
    // Cells hidden by the filter must never stay selected or be acted on.
    clearSelection();
    setPending(null);
    cancelHold();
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

  // Group actions depend on what kind of cell is selected. Covered shifts can
  // be made vacant, open shifts removed from the board, and cells with no
  // shift can get shifts added. Mixing kinds disables group actions so an
  // unintended cell never gets swept into a bulk change.
  const draftCells = selectedCells.filter((cell) => Boolean(cell.slot?.isDraft));
  const emptyCells = selectedCells.filter((cell) => !cell.slot);
  const openCells = selectedCells.filter(
    (cell) => cell.slot && !cell.slot.isDraft && cell.slot.taken === 0,
  );
  const coveredCells = selectedCells.filter(
    (cell) => cell.slot && !cell.slot.isDraft && cell.slot.taken > 0,
  );
  // Live shifts that are currently limited to selected doctors.
  const targetedCells = [...openCells, ...coveredCells].filter(
    (cell) => cell.slot?.visibility === "targeted",
  );
  const claimCells = selectedCells.filter(
    (cell) => cell.slot && eligible(cell),
  );
  const releasedSeats = coveredCells.reduce(
    (sum, cell) => sum + (cell.slot?.taken ?? 0),
    0,
  );
  const selectionKinds =
    Number(draftCells.length > 0) +
    Number(emptyCells.length > 0) +
    Number(openCells.length > 0) +
    Number(coveredCells.length > 0);
  const selectionIsMixed = selectionKinds > 1;

  const openPublishDrafts = (slotIds?: string[]) => {
    const ids = slotIds ?? draftCells.map((cell) => (cell.slot as BoardSlot).id);
    if (!onBulkPublish || ids.length === 0) return;
    setPublishAudience("all");
    setPublishTargetIds([]);
    setPublishPrompt({ mode: "draft", slotIds: ids });
  };

  const openTargetedToAll = () => {
    if (!onBulkPublish || targetedCells.length === 0) return;
    setPublishPrompt({
      mode: "open-all",
      slotIds: targetedCells.map((cell) => (cell.slot as BoardSlot).id),
    });
  };

  const togglePublishTarget = (staffId: string) => {
    setPublishTargetIds((current) =>
      current.includes(staffId)
        ? current.filter((id) => id !== staffId)
        : [...current, staffId],
    );
  };

  const openCreatePending = () => {
    setBulkAudience("all");
    setBulkTargetIds([]);
    setPending("create");
  };

  const toggleBulkTarget = (staffId: string) => {
    setBulkTargetIds((current) =>
      current.includes(staffId)
        ? current.filter((id) => id !== staffId)
        : [...current, staffId],
    );
  };

  const bulkCreatePublishLabel =
    bulkAudience === "selected" && bulkTargetIds.length > 0
      ? `Publish to ${bulkTargetIds.length} ${
          bulkTargetIds.length === 1 ? "doctor" : "doctors"
        }`
      : `Publish ${emptyCells.length} ${
          emptyCells.length === 1 ? "shift" : "shifts"
        }`;

  const confirmPublish = async () => {
    if (!publishPrompt || !onBulkPublish) return;
    if (
      publishPrompt.mode === "draft" &&
      publishAudience === "selected" &&
      publishTargetIds.length === 0
    ) {
      return;
    }
    setPublishBusy(true);
    try {
      if (publishPrompt.mode === "open-all") {
        await onBulkPublish(publishPrompt.slotIds, "all");
      } else {
        await onBulkPublish(
          publishPrompt.slotIds,
          publishAudience,
          publishAudience === "selected" ? publishTargetIds : undefined,
        );
      }
      setPublishPrompt(null);
      setPublishTargetIds([]);
      clearSelection();
    } catch {
      // Close so the page-level error banner is visible; keep the selection so
      // the admin can retry without rebuilding it.
      setPublishPrompt(null);
    } finally {
      setPublishBusy(false);
    }
  };

  const confirmPending = async (
    action: "default" | "draft" | "publish" = "default",
  ) => {
    if (!pending || selectionIsMixed) return;
    setBulkAction(action === "draft" ? "draft" : "primary");
    try {
      if (pending === "vacate") {
        const slotIds = coveredCells.map((cell) => (cell.slot as BoardSlot).id);
        await onBulkVacate?.(slotIds);
        // Offer a short-lived undo so doctors can be put straight back.
        if (onBulkRestore) {
          setUndoVacate({ slotIds, count: slotIds.length });
        }
      } else if (pending === "remove") {
        await onBulkRemove?.(
          openCells.map((cell) => (cell.slot as BoardSlot).id),
        );
        setUndoVacate(null);
      } else if (pending === "create") {
        // "draft" creates hidden drafts; "publish" creates them already live
        // for everyone or for the chosen doctors first.
        await onBulkMark?.(
          emptyCells.map((cell) => ({
            unitId: cell.unit.id,
            date: cell.date,
          })),
          action === "publish"
            ? {
                audience: bulkAudience,
                targetStaffIds:
                  bulkAudience === "selected" ? bulkTargetIds : undefined,
              }
            : undefined,
        );
        setUndoVacate(null);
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
      setBulkAction(null);
    }
  };

  const restoreDoctors = async () => {
    if (!undoVacate || !onBulkRestore) return;
    setRestoreBusy(true);
    try {
      await onBulkRestore(undoVacate.slotIds);
      setUndoVacate(null);
    } catch {
      // Keep the restore button available so the admin can try again.
    } finally {
      setRestoreBusy(false);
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

    // Drafts are admin-only and not claimable yet; they stand out with a
    // dashed border so admins can tell planned shifts from published ones.
    if (slot.isDraft) {
      return {
        bg: tokens.bg,
        border: tokens.border,
        color: tokens.muted,
        label: "Draft",
        cursor: readOnly ? "default" : "pointer",
        icon: <Pencil size={11} />,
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

  const draftCount = slots.filter((slot) => slot.isDraft).length;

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
      {role === "admin" && !readOnly && draftCount > 0 ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2"
          style={{
            background: tokens.bg,
            border: `1px dashed ${tokens.muted}`,
          }}
        >
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: tokens.ink }}>
              <Pencil size={13} color={tokens.muted} />
              {draftCount} draft {draftCount === 1 ? "shift" : "shifts"} on this
              board — doctors can&apos;t see {draftCount === 1 ? "it" : "them"} yet.
            </span>
            <span className="text-[11px]" style={{ color: tokens.muted }}>
              Publish to everyone straight away, or choose selected doctors for
              early access first.
            </span>
          </div>
          {onBulkPublish ? (
            <Button
              size="sm"
              variant="amber"
              icon={<Zap size={13} />}
              onClick={() =>
                openPublishDrafts(
                  slots
                    .filter((slot) => slot.isDraft)
                    .map((slot) => slot.id),
                )
              }
            >
              Publish {draftCount} {draftCount === 1 ? "draft" : "drafts"}
            </Button>
          ) : null}
        </div>
      ) : null}
      {undoVacate && role === "admin" && !readOnly ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2"
          style={{
            background: tokens.primaryTint,
            border: `1px solid ${tokens.primary}`,
          }}
        >
          <span className="text-xs font-semibold" style={{ color: tokens.ink }}>
            {undoVacate.count} {undoVacate.count === 1 ? "shift" : "shifts"} made
            vacant.
          </span>
          <div className="flex items-center gap-1.5">
            {onBulkRestore ? (
              <Button
                size="sm"
                variant="secondary"
                icon={<RotateCcw size={13} />}
                loading={restoreBusy}
                onClick={() => void restoreDoctors()}
              >
                Restore doctors
              </Button>
            ) : null}
            <button
              type="button"
              title="Dismiss"
              onClick={() => setUndoVacate(null)}
              className="rounded p-1"
              style={{ color: tokens.muted }}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      ) : null}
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
                selectionIsMixed ? (
                  <span className="max-w-[16rem] text-right text-[11px] font-semibold text-white/70 sm:max-w-none">
                    Mixed selection — pick only covered shifts, shifts needing
                    cover, drafts, or empty cells.
                  </span>
                ) : draftCells.length > 0 ? (
                  <>
                    <span className="text-[11px] font-semibold text-white/70">
                      Drafts are hidden from doctors.
                    </span>
                    {onBulkPublish ? (
                      <Button
                        size="sm"
                        variant="amber"
                        icon={<Zap size={13} />}
                        onClick={() => openPublishDrafts()}
                      >
                        Publish {draftCells.length}{" "}
                        {draftCells.length === 1 ? "draft" : "drafts"}
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <>
                    {targetedCells.length > 0 && onBulkPublish ? (
                      <Button
                        size="sm"
                        variant="amber"
                        icon={<Zap size={13} />}
                        onClick={openTargetedToAll}
                      >
                        Open {targetedCells.length} to all
                      </Button>
                    ) : null}
                    {coveredCells.length > 0 ? (
                      <Button
                        size="sm"
                        variant="danger"
                        icon={<X size={13} />}
                        onClick={() => setPending("vacate")}
                      >
                        Make {coveredCells.length} vacant
                      </Button>
                    ) : null}
                    {openCells.length > 0 ? (
                      <Button
                        size="sm"
                        variant="danger"
                        icon={<Trash2 size={13} />}
                        onClick={() => setPending("remove")}
                      >
                        Remove {openCells.length}{" "}
                        {openCells.length === 1 ? "shift" : "shifts"}
                      </Button>
                    ) : null}
                    {emptyCells.length > 0 ? (
                      <Button
                        size="sm"
                        variant="amber"
                        icon={<Plus size={13} />}
                        onClick={openCreatePending}
                      >
                        Add {emptyCells.length}{" "}
                        {emptyCells.length === 1 ? "shift" : "shifts"}
                      </Button>
                    ) : null}
                  </>
                )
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
              : selectMode
                ? role === "admin"
                  ? "Tap any cells to select them — across rows and columns. Then act on them together."
                  : "Tap open shifts to select them — one per day — then claim them together."
                : role === "admin"
                  ? holdToOpen
                    ? "Press and hold a cell to edit it. Use Select shifts to pick several at once."
                    : "Click a cell to edit it. Use Select shifts to act on several cells at once."
                  : holdToOpen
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

      {canFilterStatus ? (
        <div
          className="flex flex-wrap items-center gap-2 px-4 py-2.5 sm:px-5"
          style={{
            background: tokens.bg,
            borderBottom: `1px solid ${tokens.border}`,
          }}
        >
          <span
            className="text-[11px] font-semibold"
            style={{ color: tokens.muted }}
          >
            Show
          </span>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter board">
            {statusFilterOptions.map((option) => {
              const active = activeStatusFilter === option.value;
              const style = STATUS_FILTER_STYLES[option.value];
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => applyStatusFilter(option.value)}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors"
                  style={
                    active
                      ? style.active
                      : {
                          background: tokens.surface,
                          color: tokens.muted,
                          border: `1px solid ${tokens.border}`,
                        }
                  }
                >
                  {style.dot ? <span aria-hidden style={style.dot} /> : null}
                  <span>{option.label}</span>
                  <span style={{ opacity: active ? 0.85 : 0.7 }}>
                    {filterCounts[option.value]}
                  </span>
                </button>
              );
            })}
          </div>
          {activeStatusFilter !== "all" ? (
            <span className="text-[11px]" style={{ color: tokens.muted }}>
              {filterCounts[activeStatusFilter] === 0
                ? "No matching shifts in this month."
                : "Other cells are dimmed."}
            </span>
          ) : null}
        </div>
      ) : null}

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
                    const matches = matchesFilter(cell);
                    const dimmedByFilter = !matches;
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
                          tabIndex={dimmedByFilter ? -1 : 0}
                          aria-hidden={dimmedByFilter || undefined}
                          onPointerDown={(event) => start(event, cell)}
                          onPointerMove={move}
                          onPointerLeave={cancelHold}
                          onPointerEnter={() => enter(cell)}
                          onContextMenu={(event) => {
                            // Long press must not raise the browser menu.
                            if (holdToOpen && !selectMode && !dimmedByFilter)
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
                            dimmedByFilter
                              ? "Hidden by the board filter"
                              : isHolding
                              ? "Keep holding to open this shift"
                              : selectMode && !isSelected && !selectable(cell)
                                ? rowTaken(cell.date)
                                  ? "One shift per day: you already picked a shift on this day"
                                  : "This shift cannot be selected"
                                : !selectMode && holdToOpen
                                  ? role === "staff" &&
                                    cell.slot?.myAssignmentId
                                    ? "Your shift — press and hold to open it"
                                    : "Press and hold to open"
                                  : role === "staff" &&
                                      cell.slot?.myAssignmentId
                                    ? "Your shift — click to open it"
                                    : cell.slot?.claimants?.length
                                      ? cell.slot.claimants
                                          .map((item) => item.fullName)
                                          .join(", ")
                                      : undefined
                          }
                          className="relative flex h-12 select-none items-center justify-center rounded-lg px-1.5 text-center text-[10px] font-bold leading-tight"
                          style={{
                            transform: isHolding ? "scale(0.96)" : undefined,
                            boxShadow: isHolding
                              ? `0 0 0 2px ${tokens.primary}`
                              : undefined,
                            background: view.bg,
                            border: `${isSelected ? 2 : 1}px ${role === "admin" && cell.slot?.isDraft ? "dashed" : "solid"} ${isSelected ? tokens.selectRing : view.border}`,
                            color: view.color,
                            opacity: dimmedByFilter
                              ? 0.18
                              : selectMode && !isSelected && !selectable(cell)
                                ? 0.45
                                : 1,
                            filter: dimmedByFilter ? "grayscale(0.35)" : undefined,
                            cursor: dimmedByFilter
                              ? "default"
                              : selectMode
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
                          {role === "admin" && cell.slot && !selectMode && !touchDevice && !dimmedByFilter ? (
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
        {role === "admin" ? (
          <span className="flex items-center gap-1.5">
            <span style={{ width: 11, height: 11, background: tokens.bg, border: `1px dashed ${tokens.muted}`, borderRadius: 3, display: "inline-block" }} />
            Draft (admin only)
          </span>
        ) : null}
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
            : pending === "remove"
              ? "Remove shifts from needing cover?"
              : pending === "create"
                ? "Add shifts?"
                : "Claim shifts?"
        }
        subtitle={
          pending === "vacate"
            ? `${coveredCells.length} ${coveredCells.length === 1 ? "shift" : "shifts"} · ${releasedSeats} ${releasedSeats === 1 ? "claim" : "claims"}`
            : pending === "remove"
              ? `${openCells.length} ${openCells.length === 1 ? "shift" : "shifts"}`
              : pending === "create"
                ? `${emptyCells.length} ${emptyCells.length === 1 ? "shift" : "shifts"}`
                : `${claimCells.length} ${claimCells.length === 1 ? "shift" : "shifts"}`
        }
        footer={
          pending === "create" ? (
            <>
              <Button
                variant="ghost"
                disabled={bulkBusy}
                onClick={() => setPending(null)}
              >
                Cancel
              </Button>
              <Button
                variant="secondary"
                loading={bulkAction === "draft"}
                disabled={bulkBusy}
                onClick={() => void confirmPending("draft")}
              >
                Add {emptyCells.length}{" "}
                {emptyCells.length === 1 ? "draft" : "drafts"}
              </Button>
              <Button
                variant="primary"
                icon={<Zap size={13} />}
                loading={bulkAction === "primary"}
                disabled={
                  bulkBusy ||
                  (bulkAudience === "selected" && bulkTargetIds.length === 0)
                }
                onClick={() => void confirmPending("publish")}
              >
                {bulkCreatePublishLabel}
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setPending(null)}>
                Cancel
              </Button>
              <Button
                variant={
                  pending === "vacate" || pending === "remove"
                    ? "danger"
                    : "primary"
                }
                loading={bulkAction === "primary"}
                onClick={() => void confirmPending()}
              >
                {pending === "vacate"
                  ? "Make vacant"
                  : pending === "remove"
                    ? "Remove shifts"
                    : "Claim shifts"}
              </Button>
            </>
          )
        }
      >
        {pending === "vacate" ? (
          <div className="flex flex-col gap-2 text-sm" style={{ color: tokens.muted }}>
            <p>
              This releases {releasedSeats}{" "}
              {releasedSeats === 1 ? "active claim" : "active claims"} across{" "}
              {coveredCells.length}{" "}
              {coveredCells.length === 1 ? "shift" : "shifts"}.
            </p>
            <p>
              Each affected person is notified in the app and by email. The
              shifts reopen for claims immediately.
            </p>
            <p>
              Made a mistake? Use <strong>Restore doctors</strong> straight
              afterwards to put them back.
            </p>
          </div>
        ) : pending === "remove" ? (
          <div className="flex flex-col gap-2 text-sm" style={{ color: tokens.muted }}>
            <p>
              This removes {openCells.length} open{" "}
              {openCells.length === 1 ? "shift" : "shifts"} that still need
              someone to cover them.
            </p>
            <p>
              The cells go back to <strong>No shift</strong> and nobody can
              claim them. Only shifts with nobody currently assigned are
              affected.
            </p>
          </div>
        ) : pending === "create" ? (
          <div className="flex flex-col gap-3 text-sm" style={{ color: tokens.muted }}>
            <p>
              This adds {emptyCells.length}{" "}
              {emptyCells.length === 1 ? "shift" : "shifts"} to the selected
              empty cells. Each shift uses its own unit&apos;s default start
              time, duration and pay.
            </p>
            <div className="flex flex-col gap-2">
              <label
                className="flex cursor-pointer items-start gap-2 rounded-xl p-3"
                style={{
                  background:
                    bulkAudience === "all" ? tokens.primaryTint : tokens.surface,
                  border: `1px solid ${
                    bulkAudience === "all" ? tokens.primary : tokens.border
                  }`,
                }}
              >
                <input
                  type="radio"
                  name="bulk-audience"
                  checked={bulkAudience === "all"}
                  onChange={() => setBulkAudience("all")}
                  style={{ marginTop: 2, accentColor: tokens.primary }}
                />
                <span className="min-w-0">
                  <span
                    className="block text-xs font-extrabold"
                    style={{ color: tokens.ink }}
                  >
                    Publish now to all eligible doctors
                  </span>
                  <span className="block text-[11px]" style={{ color: tokens.muted }}>
                    Every active doctor on this roster can see and claim{" "}
                    {emptyCells.length === 1 ? "it" : "them"} straight away.
                    They will be notified.
                  </span>
                </span>
              </label>
              <label
                className="flex cursor-pointer items-start gap-2 rounded-xl p-3"
                style={{
                  background:
                    bulkAudience === "selected"
                      ? tokens.primaryTint
                      : tokens.surface,
                  border: `1px solid ${
                    bulkAudience === "selected" ? tokens.primary : tokens.border
                  }`,
                }}
              >
                <input
                  type="radio"
                  name="bulk-audience"
                  checked={bulkAudience === "selected"}
                  onChange={() => setBulkAudience("selected")}
                  style={{ marginTop: 2, accentColor: tokens.primary }}
                />
                <span className="min-w-0">
                  <span
                    className="block text-xs font-extrabold"
                    style={{ color: tokens.ink }}
                  >
                    Publish now to selected doctors first (early access)
                  </span>
                  <span className="block text-[11px]" style={{ color: tokens.muted }}>
                    Only the doctors you choose can see and claim{" "}
                    {emptyCells.length === 1 ? "it" : "them"}. You can open{" "}
                    {emptyCells.length === 1 ? "it" : "them"} to everyone later.
                  </span>
                </span>
              </label>
            </div>

            {bulkAudience === "selected" ? (
              <>
                <div
                  className="text-[11px] font-bold uppercase tracking-wide"
                  style={{ color: tokens.muted }}
                >
                  Who gets early access?
                </div>
                {members.length === 0 ? (
                  <div
                    className="rounded-xl p-3 text-xs font-medium"
                    style={{
                      background: tokens.bg,
                      border: `1px solid ${tokens.border}`,
                    }}
                  >
                    No active doctors on this roster yet.
                  </div>
                ) : (
                  <div
                    className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-xl p-2"
                    style={{
                      background: tokens.surface,
                      border: `1px solid ${tokens.border}`,
                    }}
                  >
                    {members.map((member) => {
                      const checked = bulkTargetIds.includes(member.staffId);
                      return (
                        <label
                          key={member.staffId}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold"
                          style={{
                            color: tokens.ink,
                            background: checked
                              ? tokens.primaryTint
                              : "transparent",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleBulkTarget(member.staffId)}
                            style={{ accentColor: tokens.primary }}
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {member.fullName}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
                {bulkTargetIds.length > 0 ? (
                  <div
                    className="flex items-start gap-1.5 text-xs font-semibold"
                    style={{ color: tokens.amberInk }}
                  >
                    <Zap
                      size={13}
                      className="mt-0.5 shrink-0"
                      color={tokens.amberInk}
                      fill={tokens.amber}
                    />
                    <span>
                      {bulkTargetIds.length}{" "}
                      {bulkTargetIds.length === 1 ? "doctor" : "doctors"} will
                      get early access and be notified in the app.
                    </span>
                  </div>
                ) : (
                  <div
                    className="text-[11px] font-medium"
                    style={{ color: tokens.muted }}
                  >
                    Choose at least one doctor to publish.
                  </div>
                )}
              </>
            ) : null}

            <div
              className="text-[11px] font-medium"
              style={{ color: tokens.muted }}
            >
              Not ready to publish? Use{" "}
              <strong>
                Add {emptyCells.length}{" "}
                {emptyCells.length === 1 ? "draft" : "drafts"}
              </strong>{" "}
              to keep {emptyCells.length === 1 ? "it" : "them"} hidden from
              doctors until you publish from the board.
            </div>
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

      <Modal
        open={publishPrompt !== null}
        onClose={() => {
          if (!publishBusy) setPublishPrompt(null);
        }}
        title={
          publishPrompt?.mode === "open-all"
            ? "Open to all doctors?"
            : `Publish ${publishPrompt?.slotIds.length ?? 0} ${
                publishPrompt?.slotIds.length === 1 ? "draft shift" : "draft shifts"
              }?`
        }
        subtitle={
          publishPrompt?.mode === "open-all"
            ? `${publishPrompt.slotIds.length} ${
                publishPrompt.slotIds.length === 1 ? "shift" : "shifts"
              } with early access`
            : "Drafts are hidden from doctors until you publish them."
        }
        footer={
          <>
            <Button
              variant="ghost"
              disabled={publishBusy}
              onClick={() => setPublishPrompt(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={publishBusy}
              disabled={
                publishPrompt?.mode === "draft" &&
                publishAudience === "selected" &&
                publishTargetIds.length === 0
              }
              onClick={() => void confirmPublish()}
            >
              {publishPrompt?.mode === "open-all"
                ? "Open to all"
                : publishAudience === "selected"
                  ? `Publish to ${publishTargetIds.length || "selected"} ${
                      publishTargetIds.length === 1 ? "doctor" : "doctors"
                    }`
                  : "Publish to all doctors"}
            </Button>
          </>
        }
      >
        {publishPrompt?.mode === "open-all" ? (
          <div className="flex flex-col gap-2 text-sm" style={{ color: tokens.muted }}>
            <p>
              {publishPrompt.slotIds.length}{" "}
              {publishPrompt.slotIds.length === 1 ? "shift is" : "shifts are"}{" "}
              currently limited to the doctors with early access.
            </p>
            <p>
              Opening{" "}
              {publishPrompt.slotIds.length === 1 ? "it" : "them"} lets every
              eligible doctor on this roster see and claim them. Doctors who
              could not see them before will be notified.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-3 text-sm" style={{ color: tokens.muted }}>
            <p>
              Publish these drafts to everyone on the roster, or give selected
              doctors early access first and open them to everyone later.
            </p>
            <div className="flex flex-col gap-2">
              <label
                className="flex cursor-pointer items-start gap-2 rounded-xl p-3"
                style={{
                  background:
                    publishAudience === "all" ? tokens.primaryTint : tokens.surface,
                  border: `1px solid ${
                    publishAudience === "all" ? tokens.primary : tokens.border
                  }`,
                }}
              >
                <input
                  type="radio"
                  name="publish-audience"
                  checked={publishAudience === "all"}
                  onChange={() => setPublishAudience("all")}
                  style={{ marginTop: 2, accentColor: tokens.primary }}
                />
                <span className="min-w-0">
                  <span
                    className="block text-xs font-extrabold"
                    style={{ color: tokens.ink }}
                  >
                    All eligible doctors
                  </span>
                  <span className="block text-[11px]" style={{ color: tokens.muted }}>
                    Every active doctor on this roster can see and claim{" "}
                    {publishPrompt?.slotIds.length === 1 ? "it" : "them"} straight
                    away. They will be notified.
                  </span>
                </span>
              </label>
              <label
                className="flex cursor-pointer items-start gap-2 rounded-xl p-3"
                style={{
                  background:
                    publishAudience === "selected"
                      ? tokens.primaryTint
                      : tokens.surface,
                  border: `1px solid ${
                    publishAudience === "selected" ? tokens.primary : tokens.border
                  }`,
                }}
              >
                <input
                  type="radio"
                  name="publish-audience"
                  checked={publishAudience === "selected"}
                  onChange={() => setPublishAudience("selected")}
                  style={{ marginTop: 2, accentColor: tokens.primary }}
                />
                <span className="min-w-0">
                  <span
                    className="block text-xs font-extrabold"
                    style={{ color: tokens.ink }}
                  >
                    Selected doctors first (early access)
                  </span>
                  <span className="block text-[11px]" style={{ color: tokens.muted }}>
                    Only the doctors you choose can see and claim{" "}
                    {publishPrompt?.slotIds.length === 1 ? "it" : "them"}. You can
                    open {publishPrompt?.slotIds.length === 1 ? "it" : "them"} to
                    everyone later.
                  </span>
                </span>
              </label>
            </div>

            {publishAudience === "selected" ? (
              <>
                <div
                  className="text-[11px] font-bold uppercase tracking-wide"
                  style={{ color: tokens.muted }}
                >
                  Who gets early access?
                </div>
                {members.length === 0 ? (
                  <div
                    className="rounded-xl p-3 text-xs font-medium"
                    style={{
                      background: tokens.bg,
                      border: `1px solid ${tokens.border}`,
                      color: tokens.muted,
                    }}
                  >
                    No active doctors on this roster yet.
                  </div>
                ) : (
                  <div
                    className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-xl p-2"
                    style={{
                      background: tokens.surface,
                      border: `1px solid ${tokens.border}`,
                    }}
                  >
                    {members.map((member) => {
                      const checked = publishTargetIds.includes(member.staffId);
                      return (
                        <label
                          key={member.staffId}
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold"
                          style={{
                            color: tokens.ink,
                            background: checked
                              ? tokens.primaryTint
                              : "transparent",
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePublishTarget(member.staffId)}
                            style={{ accentColor: tokens.primary }}
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {member.fullName}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
                {publishTargetIds.length > 0 ? (
                  <div
                    className="flex items-start gap-1.5 text-xs font-semibold"
                    style={{ color: tokens.amberInk }}
                  >
                    <Zap
                      size={13}
                      className="mt-0.5 shrink-0"
                      color={tokens.amberInk}
                      fill={tokens.amber}
                    />
                    <span>
                      {publishTargetIds.length}{" "}
                      {publishTargetIds.length === 1 ? "doctor" : "doctors"} will
                      get early access and be notified in the app.
                    </span>
                  </div>
                ) : (
                  <div
                    className="text-[11px] font-medium"
                    style={{ color: tokens.muted }}
                  >
                    Choose at least one doctor to publish.
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}
      </Modal>
    </>
  );
}
