import { describe, expect, it } from "vitest";
import {
  csvCell,
  financeCsv,
  financeDefaultRange,
  financeIsDateKey,
  financeMonthBounds,
  financeMonthRange,
  financeShiftDays,
  financeShiftMonths,
  type FinanceCsvRow,
} from "../netlify/functions/lib/finance.js";

const row: FinanceCsvRow = {
  id: "payment-1",
  staffName: "Ada Okafor, MD",
  profession: "Medical Officer",
  phone: "+2348012345678",
  rosterName: "Medical Officers",
  unitName: "OPD",
  slotDate: "2026-02-14",
  startTime: "2026-02-14T08:00:00.000Z",
  endTime: "2026-02-14T16:00:00.000Z",
  amountNgn: 25000,
  status: "paid",
  signInAt: "2026-02-14T08:05:00.000Z",
  signOutAt: "2026-02-14T16:02:00.000Z",
  flagged: false,
  flagReason: null,
  bankName: "Test Bank",
  accountName: "Ada Okafor",
  accountNumber: "0123456789",
  paymentReference: "TRF-001",
  note: null,
  confirmedAt: "2026-02-15T10:00:00.000Z",
  paidAt: "2026-02-16T10:00:00.000Z",
};

describe("finance helpers", () => {
  it("computes month boundaries", () => {
    expect(financeMonthBounds("2026-02")).toEqual({
      from: "2026-02-01",
      to: "2026-03-01",
    });
    expect(financeMonthBounds("2026-12")).toEqual({
      from: "2026-12-01",
      to: "2027-01-01",
    });
  });

  it("builds inclusive admin date ranges", () => {
    expect(financeMonthRange("2026-02")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(financeDefaultRange(new Date("2026-03-31T12:00:00.000Z"))).toEqual({
      from: "2026-03-01",
      to: "2026-03-31",
    });
    expect(financeShiftDays("2026-03-01", -7)).toBe("2026-02-22");
    expect(financeShiftMonths("2026-03-31", -1)).toBe("2026-02-28");
  });

  it("validates date keys", () => {
    expect(financeIsDateKey("2026-02-28")).toBe(true);
    expect(financeIsDateKey("2026-02-30")).toBe(false);
    expect(financeIsDateKey("2026-2-28")).toBe(false);
  });

  it("escapes CSV values safely", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell("Ada, \"A\"\nOkafor")).toBe("\"Ada, \"\"A\"\"\nOkafor\"");
    expect(csvCell("+2348012345678")).toBe("'+2348012345678");
    expect(csvCell(25000)).toBe("25000");
  });

  it("exports one CSV row per payment", () => {
    const lines = financeCsv([row]).split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("\"Ada Okafor, MD\"");
    expect(lines[1]).toContain("'+2348012345678");
    expect(lines[1]).toContain("TRF-001");
  });
});
