import { describe, expect, it } from "vitest";
import {
  boardColumnWidths,
  boardFilterCounts,
  canSelectCell,
  cellKey,
  matchesBoardFilter,
  slotBoardStatus,
} from "../src/lib/grid.js";

const PORTRAIT_WIDTHS = [320, 360, 375, 390, 414, 430];

describe("board column widths", () => {
  it("fits four unit columns on common portrait phone widths", () => {
    for (const width of PORTRAIT_WIDTHS) {
      const layout = boardColumnWidths(width, 4);
      expect(layout.compact).toBe(true);
      expect(layout.dateColWidth + layout.unitColWidth * 4).toBeLessThanOrEqual(
        width,
      );
      expect(layout.unitColWidth).toBeGreaterThanOrEqual(58);
    }
  });

  it("keeps four columns visible when a roster has more than four units", () => {
    const width = 390;
    const fourUnits = boardColumnWidths(width, 4);
    const eightUnits = boardColumnWidths(width, 8);

    expect(eightUnits.unitColWidth).toBe(fourUnits.unitColWidth);
    // The extra units overflow into horizontal scroll rather than squeezing.
    expect(eightUnits.tableMinWidth).toBeGreaterThan(width);
  });

  it("uses the roomy desktop widths on wider screens", () => {
    const layout = boardColumnWidths(1180, 5);
    expect(layout.compact).toBe(false);
    expect(layout.dateColWidth).toBe(86);
    expect(layout.unitColWidth).toBe(122);
    expect(layout.tableMinWidth).toBe(86 + 5 * 122);
  });

  it("caps compact unit width when there are fewer than four units", () => {
    const layout = boardColumnWidths(390, 2);
    expect(layout.compact).toBe(true);
    expect(layout.unitColWidth).toBe(160);
  });
});

describe("one shift per day selection", () => {
  const day = "2026-12-24";
  const otherDay = "2026-12-25";
  const unitA = "unit-a";
  const unitB = "unit-b";

  it("allows the first cell of a day", () => {
    const selected = new Set<string>();
    expect(canSelectCell({ unitId: unitA, date: day }, selected, true)).toBe(
      true,
    );
  });

  it("blocks a second cell on the same day, even for admins", () => {
    const selected = new Set([cellKey(unitA, day)]);
    expect(canSelectCell({ unitId: unitB, date: day }, selected, true)).toBe(
      false,
    );
  });

  it("allows cells on other days", () => {
    const selected = new Set([cellKey(unitA, day)]);
    expect(
      canSelectCell({ unitId: unitB, date: otherDay }, selected, true),
    ).toBe(true);
  });

  it("keeps an already selected cell selectable so it can be unticked", () => {
    const selected = new Set([cellKey(unitA, day)]);
    expect(canSelectCell({ unitId: unitA, date: day }, selected, true)).toBe(
      true,
    );
  });

  it("still blocks a shift the user is not eligible for", () => {
    const selected = new Set<string>();
    expect(
      canSelectCell({ unitId: unitA, date: day }, selected, false),
    ).toBe(false);
  });

  it("lets admins pick several cells on the same day", () => {
    const selected = new Set([cellKey(unitA, day)]);
    expect(
      canSelectCell({ unitId: unitB, date: day }, selected, true, true),
    ).toBe(true);
  });

  it("lets admins mix cells across the same row and column", () => {
    const selected = new Set([
      cellKey(unitA, day),
      cellKey(unitA, otherDay),
      cellKey(unitB, day),
    ]);
    expect(
      canSelectCell({ unitId: unitB, date: otherDay }, selected, true, true),
    ).toBe(true);
    expect(
      canSelectCell({ unitId: unitA, date: day }, selected, true, true),
    ).toBe(true);
  });
});

describe("board status filter", () => {
  const draft = { isDraft: true, taken: 0, capacity: 1 };
  const filledDraft = { isDraft: true, taken: 1, capacity: 1 };
  const open = { isDraft: false, taken: 0, capacity: 1 };
  const openWithSeats = { isDraft: false, taken: 0, capacity: 2 };
  const partial = { isDraft: false, taken: 1, capacity: 2 };
  const full = { isDraft: false, taken: 1, capacity: 1 };
  const fullMulti = { isDraft: false, taken: 2, capacity: 2 };

  it("puts drafts first, full shifts in taken, and the rest in need cover", () => {
    expect(slotBoardStatus(draft)).toBe("draft");
    expect(slotBoardStatus(filledDraft)).toBe("draft");
    expect(slotBoardStatus(open)).toBe("need_cover");
    expect(slotBoardStatus(openWithSeats)).toBe("need_cover");
    expect(slotBoardStatus(partial)).toBe("need_cover");
    expect(slotBoardStatus(full)).toBe("taken");
    expect(slotBoardStatus(fullMulti)).toBe("taken");
  });

  it("matches slots only in their own bucket, plus everything in All", () => {
    expect(matchesBoardFilter(draft, "all")).toBe(true);
    expect(matchesBoardFilter(draft, "draft")).toBe(true);
    expect(matchesBoardFilter(draft, "need_cover")).toBe(false);
    expect(matchesBoardFilter(draft, "taken")).toBe(false);

    expect(matchesBoardFilter(open, "need_cover")).toBe(true);
    expect(matchesBoardFilter(open, "taken")).toBe(false);
    expect(matchesBoardFilter(partial, "need_cover")).toBe(true);
    expect(matchesBoardFilter(partial, "taken")).toBe(false);

    expect(matchesBoardFilter(full, "taken")).toBe(true);
    expect(matchesBoardFilter(full, "need_cover")).toBe(false);
  });

  it("hides empty cells under every status filter but keeps them in All", () => {
    expect(matchesBoardFilter(null, "all")).toBe(true);
    expect(matchesBoardFilter(null, "draft")).toBe(false);
    expect(matchesBoardFilter(null, "need_cover")).toBe(false);
    expect(matchesBoardFilter(null, "taken")).toBe(false);
    expect(matchesBoardFilter(undefined, "taken")).toBe(false);
  });

  it("counts every bucket with All equal to the total", () => {
    const counts = boardFilterCounts([
      draft,
      filledDraft,
      open,
      openWithSeats,
      partial,
      full,
      fullMulti,
    ]);
    expect(counts).toEqual({
      all: 7,
      draft: 2,
      need_cover: 3,
      taken: 2,
      targeted: 0,
      needs_reconfirm: 0,
      manual: 0,
    });
  });

  it("matches targeted, reconfirm and manual slots by attribute", () => {
    const targeted = {
      isDraft: false,
      taken: 0,
      capacity: 1,
      visibility: "targeted" as const,
      claimants: [],
    };
    const takenTargeted = {
      isDraft: false,
      taken: 1,
      capacity: 1,
      visibility: "targeted" as const,
      claimants: [{ status: "booked", isPlaceholder: false }],
    };
    const reconfirm = {
      isDraft: false,
      taken: 1,
      capacity: 1,
      visibility: "broadcast" as const,
      claimants: [{ status: "pending_reconfirmation", isPlaceholder: false }],
    };
    const manual = {
      isDraft: false,
      taken: 1,
      capacity: 1,
      visibility: "broadcast" as const,
      claimants: [{ status: "booked", isPlaceholder: true }],
    };
    const manualNeedsConfirm = {
      isDraft: false,
      taken: 1,
      capacity: 1,
      visibility: "targeted" as const,
      claimants: [{ status: "pending_reconfirmation", isPlaceholder: true }],
    };

    expect(matchesBoardFilter(targeted, "targeted")).toBe(true);
    expect(matchesBoardFilter(targeted, "need_cover")).toBe(true);
    expect(matchesBoardFilter(targeted, "taken")).toBe(false);
    expect(matchesBoardFilter(takenTargeted, "targeted")).toBe(true);
    expect(matchesBoardFilter(takenTargeted, "taken")).toBe(true);

    expect(matchesBoardFilter(reconfirm, "needs_reconfirm")).toBe(true);
    expect(matchesBoardFilter(reconfirm, "taken")).toBe(true);
    expect(matchesBoardFilter(open, "needs_reconfirm")).toBe(false);

    expect(matchesBoardFilter(manual, "manual")).toBe(true);
    expect(matchesBoardFilter(manual, "taken")).toBe(true);
    expect(matchesBoardFilter(open, "manual")).toBe(false);

    // A slot can match multiple attribute filters; counts must reflect that.
    expect(matchesBoardFilter(manualNeedsConfirm, "manual")).toBe(true);
    expect(matchesBoardFilter(manualNeedsConfirm, "needs_reconfirm")).toBe(true);
    expect(matchesBoardFilter(manualNeedsConfirm, "targeted")).toBe(true);

    const counts = boardFilterCounts([
      open,
      targeted,
      takenTargeted,
      reconfirm,
      manual,
      manualNeedsConfirm,
      draft,
    ]);
    expect(counts).toEqual({
      all: 7,
      draft: 1,
      need_cover: 2,
      taken: 4,
      targeted: 3,
      needs_reconfirm: 2,
      manual: 2,
    });
  });
});
