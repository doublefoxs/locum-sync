import { describe, expect, it } from "vitest";
import {
  accountNameMismatch,
  paymentAttendanceSummary,
} from "../src/lib/financeReview.js";

const base = {
  startTime: "2026-02-14T08:00:00.000Z",
  endTime: "2026-02-14T16:00:00.000Z",
  signInAt: "2026-02-14T08:05:00.000Z",
  signOutAt: "2026-02-14T16:02:00.000Z",
  signInMethod: "qr",
  signOutMethod: "qr",
  graceMinutes: 15,
  manualEntry: false,
};

describe("finance review helpers", () => {
  it("flags only clearly different account names", () => {
    expect(accountNameMismatch("Ada Okafor", "ada okafor")).toBe(false);
    expect(accountNameMismatch("Ada Okafor", "Dr Ada Okafor")).toBe(false);
    expect(accountNameMismatch("Ada Okafor", "Other Account")).toBe(true);
    expect(accountNameMismatch("Ada Okafor", null)).toBe(false);
  });

  it("summarises attendance timing", () => {
    expect(paymentAttendanceSummary({ ...base, signInAt: "2026-02-14T08:20:00.000Z" })).toMatchObject({
      timing: "Late (20 min)",
      hoursWorked: "7h 42m",
      methodLabel: "QR scan",
    });
    expect(paymentAttendanceSummary({ ...base, signOutAt: "2026-02-14T15:30:00.000Z" })).toMatchObject({
      timing: "Left early",
    });
    expect(paymentAttendanceSummary(base)).toMatchObject({
      timing: "On time",
      methodLabel: "QR scan",
    });
  });

  it("marks manual attendance", () => {
    expect(
      paymentAttendanceSummary({
        ...base,
        signInMethod: "manual",
        signOutMethod: "manual",
        manualEntry: true,
      }).methodLabel,
    ).toBe("Manual");
  });
});
