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

/**
 * Whether a cell may join the current multi-select.
 *
 * Rows are days, and two units on the same day usually overlap in time, so only
 * one cell per row can ever be part of a selection. A cell that is already
 * selected always stays selectable so it can be unticked again.
 */
export function canSelectCell(
  cell: { unitId: string; date: string },
  selected: ReadonlySet<string>,
  otherwiseEligible: boolean,
): boolean {
  const key = cellKey(cell.unitId, cell.date);
  if (selected.has(key)) return true;
  for (const selectedKey of selected) {
    if (cellDate(selectedKey) === cell.date) return false;
  }
  return otherwiseEligible;
}
