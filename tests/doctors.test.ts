import { describe, expect, it } from "vitest";
import {
  doctorInviteState,
  doctorMatchesQuery,
  summarizeDoctorShifts,
} from "../src/lib/doctors.js";

const shift = (
  status: string,
  payNgn: number,
  startAt: string,
): { status: string; payNgn: number; startAt: string } => ({
  status,
  payNgn,
  startAt,
});

describe("doctor shift summaries", () => {
  it("counts held shifts and ignores released or cancelled history", () => {
    const summary = summarizeDoctorShifts([
      shift("completed", 50_000, "2026-12-01T08:00:00.000Z"),
      shift("booked", 40_000, "2026-12-05T08:00:00.000Z"),
      shift("released", 30_000, "2026-12-03T08:00:00.000Z"),
      shift("cancelled", 20_000, "2026-12-04T08:00:00.000Z"),
    ]);

    expect(summary.shiftCount).toBe(2);
    expect(summary.completedCount).toBe(1);
    expect(summary.totalPayNgn).toBe(90_000);
    expect(summary.lastShiftAt).toBe("2026-12-05T08:00:00.000Z");
  });

  it("keeps a no-show in the count but not in the pay total", () => {
    const summary = summarizeDoctorShifts([
      shift("completed", 50_000, "2026-12-01T08:00:00.000Z"),
      shift("no_show", 50_000, "2026-12-02T08:00:00.000Z"),
    ]);

    expect(summary.shiftCount).toBe(2);
    expect(summary.completedCount).toBe(1);
    expect(summary.totalPayNgn).toBe(50_000);
  });

  it("returns an empty summary when there are no shifts", () => {
    expect(summarizeDoctorShifts([])).toEqual({
      shiftCount: 0,
      completedCount: 0,
      totalPayNgn: 0,
      lastShiftAt: null,
    });
  });
});

describe("doctor search matching", () => {
  const doctor = { fullName: "Dr. Amina Yusuf", email: "amina@example.com" };

  it("matches part of a name regardless of case", () => {
    expect(doctorMatchesQuery(doctor, "Amin")).toBe(true);
    expect(doctorMatchesQuery(doctor, "yusuf")).toBe(true);
  });

  it("matches an email", () => {
    expect(doctorMatchesQuery(doctor, "example.com")).toBe(true);
  });

  it("does not match an unrelated query", () => {
    expect(doctorMatchesQuery(doctor, "cardiology")).toBe(false);
  });

  it("matches everyone when the query is blank", () => {
    expect(doctorMatchesQuery(doctor, "   ")).toBe(true);
  });
});

describe("doctor invite state", () => {
  const now = new Date("2026-12-02T12:00:00.000Z").getTime();

  it("is open before it is accepted or expired", () => {
    expect(
      doctorInviteState(
        {
          token: "abc",
          acceptedAt: null,
          expiresAt: "2026-12-16T12:00:00.000Z",
        },
        now,
      ),
    ).toBe("open");
  });

  it("reports an accepted invite even after its expiry date", () => {
    expect(
      doctorInviteState(
        {
          token: "abc",
          acceptedAt: "2026-12-02T10:00:00.000Z",
          expiresAt: "2026-12-01T12:00:00.000Z",
        },
        now,
      ),
    ).toBe("accepted");
  });

  it("expires at the exact expiry moment", () => {
    expect(
      doctorInviteState(
        {
          token: "abc",
          acceptedAt: null,
          expiresAt: "2026-12-02T12:00:00.000Z",
        },
        now,
      ),
    ).toBe("expired");
  });

  it("is missing without a token", () => {
    expect(
      doctorInviteState({ token: null, acceptedAt: null, expiresAt: null }, now),
    ).toBe("missing");
  });
});
