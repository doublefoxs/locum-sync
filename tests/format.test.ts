import { describe, expect, it } from "vitest";
import {
  dateLabel,
  durationLabel,
  initials,
  isDateKey,
  monthKey,
  monthLabel,
  naira,
  shiftMonth,
  shortName,
} from "../src/lib/format.js";

describe("format helpers", () => {
  it("formats naira amounts", () => {
    expect(naira(150000)).toBe("₦150,000");
    expect(naira(-30)).toBe("₦0");
  });

  it("formats month labels and keys", () => {
    expect(monthKey(new Date(2026, 10, 25))).toBe("2026-11");
    expect(monthLabel("2026-11")).toBe("November 2026");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });

  it("formats dates and durations", () => {
    expect(dateLabel("2026-11-25")).toBe("Wed 25");
    expect(durationLabel(1440)).toBe("24h");
    expect(durationLabel(90)).toBe("1h 30m");
  });

  it("only accepts date keys that match grid cell keys", () => {
    expect(isDateKey("2026-11-25")).toBe(true);
    expect(isDateKey("2026-11-24T23:00:00.000Z")).toBe(false);
    expect(isDateKey("2026-02-30")).toBe(false);
  });

  it("builds initials", () => {
    expect(initials("Ada Okafor")).toBe("AO");
    expect(initials("Dr. Amina Yusuf")).toBe("AY");
    expect(initials("Dr.")).toBe("D");
  });

  it("shows a doctor's first name, not just the title", () => {
    expect(shortName("Dr. Amina Yusuf")).toBe("Dr. Amina");
    expect(shortName("Dr Amina Yusuf")).toBe("Dr. Amina");
    expect(shortName("dr amina yusuf")).toBe("Dr. Amina");
    expect(shortName("Amina Yusuf")).toBe("Amina");
    expect(shortName("Dr.")).toBe("Dr.");
    expect(shortName("")).toBe("");
    expect(shortName(undefined)).toBe("");
  });
});
