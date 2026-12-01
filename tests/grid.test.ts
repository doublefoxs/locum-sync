import { describe, expect, it } from "vitest";
import {
  boardColumnWidths,
  canSelectCell,
  cellKey,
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
});
