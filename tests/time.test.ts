import { describe, expect, it } from "vitest";
import {
  displayTime,
  endAt,
  monthBounds,
  overlaps,
  zonedStart,
} from "../netlify/functions/lib/time.js";

describe("time helpers", () => {
  it("converts a Lagos local start time to UTC", () => {
    const start = zonedStart("2026-11-25", "08:00", "Africa/Lagos");
    expect(start.toISOString()).toBe("2026-11-25T07:00:00.000Z");
    expect(displayTime(start.toISOString(), "Africa/Lagos")).toBe("8:00 AM");
  });

  it("adds minutes to build the end time", () => {
    const start = new Date("2026-11-25T07:00:00.000Z");
    expect(endAt(start, 1440).toISOString()).toBe("2026-11-26T07:00:00.000Z");
  });

  it("builds month bounds including leap years", () => {
    expect(monthBounds("2026-02")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(monthBounds("2028-02").to).toBe("2028-02-29");
  });

  it("detects overlapping and adjacent shifts", () => {
    const aStart = "2026-11-25T07:00:00.000Z";
    const aEnd = "2026-11-25T15:00:00.000Z";
    expect(overlaps(aStart, aEnd, "2026-11-25T14:00:00.000Z", "2026-11-25T22:00:00.000Z")).toBe(true);
    expect(overlaps(aStart, aEnd, "2026-11-25T15:00:00.000Z", "2026-11-25T23:00:00.000Z")).toBe(false);
  });
});
