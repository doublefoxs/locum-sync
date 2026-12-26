const COMPACT_BREAKPOINT = 640;
const COMPACT_DATE_WIDTH = 46;
const DESKTOP_DATE_WIDTH = 86;
const COMPACT_MIN_UNIT_WIDTH = 58;
const COMPACT_MAX_UNIT_WIDTH = 160;
const DESKTOP_UNIT_WIDTH = 122;
const UNITS_VISIBLE_IN_PORTRAIT = 4;
// Borders/rounding can eat a pixel or two, so leave a small buffer when
// packing the compact columns.
const COMPACT_GUTTER = 2;

export type BoardColumnWidths = {
  compact: boolean;
  dateColWidth: number;
  unitColWidth: number;
  tableMinWidth: number;
};

/**
 * Pick board column widths for the available space.
 *
 * On phones we shrink the unit columns so four units fit in portrait without
 * rotating the device. Rosters with more than four units still scroll
 * horizontally. Wider screens keep the comfortable fixed widths.
 */
export function boardColumnWidths(
  containerWidth: number,
  unitCount: number,
): BoardColumnWidths {
  const compact =
    containerWidth > 0 && containerWidth < COMPACT_BREAKPOINT;
  const dateColWidth = compact ? COMPACT_DATE_WIDTH : DESKTOP_DATE_WIDTH;
  const unitsToFit = Math.min(
    Math.max(unitCount, 1),
    UNITS_VISIBLE_IN_PORTRAIT,
  );

  const unitColWidth = compact
    ? Math.max(
        COMPACT_MIN_UNIT_WIDTH,
        Math.min(
          COMPACT_MAX_UNIT_WIDTH,
          Math.floor(
            (containerWidth - dateColWidth - COMPACT_GUTTER) / unitsToFit,
          ),
        ),
      )
    : DESKTOP_UNIT_WIDTH;

  return {
    compact,
    dateColWidth,
    unitColWidth,
    tableMinWidth: dateColWidth + Math.max(unitCount, 0) * unitColWidth,
  };
}

/** A grid cell key: `${unitId}|${date}`. */
export function cellKey(unitId: string, date: string): string {
  return `${unitId}|${date}`;
}

/** The date half of a cell key, or null when the key is malformed. */
export function cellDate(key: string): string | null {
  const separator = key.indexOf("|");
  return separator < 0 ? null : key.slice(separator + 1);
}

export type BoardStatusFilter =
  | "all"
  | "draft"
  | "need_cover"
  | "taken"
  | "targeted"
  | "needs_reconfirm"
  | "manual";

export type BoardStatusSlot = {
  isDraft: boolean;
  taken: number;
  capacity: number;
  visibility?: "broadcast" | "targeted";
  claimants?: Array<{
    status?: string;
    isPlaceholder?: boolean;
  }>;
};

/** Which board filter bucket a slot belongs to. Drafts never count as taken. */
export function slotBoardStatus(
  slot: BoardStatusSlot,
): "draft" | "need_cover" | "taken" {
  if (slot.isDraft) return "draft";
  return slot.taken >= slot.capacity ? "taken" : "need_cover";
}

function hasPendingReconfirmation(slot: BoardStatusSlot): boolean {
  return (slot.claimants ?? []).some(
    (claimant) => claimant.status === "pending_reconfirmation",
  );
}

function hasManualClaimant(slot: BoardStatusSlot): boolean {
  return (slot.claimants ?? []).some((claimant) => claimant.isPlaceholder);
}

/**
 * Whether a board cell should stay visible under the status filter.
 * "all" shows every cell including empty ones. The state buckets
 * (draft/need cover/taken) are mutually exclusive; the attribute filters
 * (targeted/needs reconfirm/manual) match slots with that property.
 */
export function matchesBoardFilter(
  slot: BoardStatusSlot | null | undefined,
  filter: BoardStatusFilter,
): boolean {
  if (filter === "all") return true;
  if (!slot) return false;
  switch (filter) {
    case "draft":
    case "need_cover":
    case "taken":
      return slotBoardStatus(slot) === filter;
    case "targeted":
      return !slot.isDraft && slot.visibility === "targeted";
    case "needs_reconfirm":
      return hasPendingReconfirmation(slot);
    case "manual":
      return hasManualClaimant(slot);
  }
}

/** Counts for each filter chip. "all" counts every slot on the board. */
export function boardFilterCounts(
  slots: readonly BoardStatusSlot[],
): Record<BoardStatusFilter, number> {
  const counts: Record<BoardStatusFilter, number> = {
    all: slots.length,
    draft: 0,
    need_cover: 0,
    taken: 0,
    targeted: 0,
    needs_reconfirm: 0,
    manual: 0,
  };
  for (const slot of slots) {
    counts[slotBoardStatus(slot)] += 1;
    if (!slot.isDraft && slot.visibility === "targeted") counts.targeted += 1;
    if (hasPendingReconfirmation(slot)) counts.needs_reconfirm += 1;
    if (hasManualClaimant(slot)) counts.manual += 1;
  }
  return counts;
}

/**
 * Whether a cell may join the current multi-select.
 *
 * Doctors may only pick one cell per row because two units on the same day
 * usually overlap in time. Admins can pick any combination across rows and
 * columns (`allowSameDay`). A cell that is already selected always stays
 * selectable so it can be unticked again.
 */
export function canSelectCell(
  cell: { unitId: string; date: string },
  selected: ReadonlySet<string>,
  otherwiseEligible: boolean,
  allowSameDay = false,
): boolean {
  const key = cellKey(cell.unitId, cell.date);
  if (selected.has(key)) return true;
  if (!allowSameDay) {
    for (const selectedKey of selected) {
      if (cellDate(selectedKey) === cell.date) return false;
    }
  }
  return otherwiseEligible;
}
