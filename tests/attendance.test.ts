import { describe, expect, it } from "vitest";
import {
  assertManualAttendanceTimes,
  attendanceState,
} from "../netlify/functions/lib/attendance.js";
import { extractQrToken, isShiftDayReached } from "../src/lib/attendance";
import {
  hashDeviceSecret,
  issueDeskQrToken,
  verifyDeskQrToken,
  verifyDeviceSecret,
} from "../netlify/functions/lib/deskAuth.js";

process.env.DESK_TOKEN_SECRET = "test-desk-token-secret";

const assignment = {
  status: "booked",
  start_at: "2026-01-01T08:00:00.000Z",
  grace_minutes: 15,
};

describe("attendance state", () => {
  it("moves through the scheduled states", () => {
    expect(attendanceState(assignment, null, new Date("2026-01-01T07:50:00.000Z"))).toBe("Upcoming");
    expect(attendanceState(assignment, null, new Date("2026-01-01T08:10:00.000Z"))).toBe("Grace period");
    expect(attendanceState(assignment, null, new Date("2026-01-01T08:20:00.000Z"))).toBe("Not arrived · overdue");
  });

  it("reflects signed-in and completed attendance", () => {
    expect(
      attendanceState(
        assignment,
        { sign_in_at: "2026-01-01T08:05:00.000Z", sign_out_at: null, sign_in_late: false },
        new Date("2026-01-01T09:00:00.000Z"),
      ),
    ).toBe("On duty · on time");
    expect(
      attendanceState(
        assignment,
        { sign_in_at: "2026-01-01T08:20:00.000Z", sign_out_at: null, sign_in_late: true },
        new Date("2026-01-01T09:00:00.000Z"),
      ),
    ).toBe("On duty · arrived late");
    expect(
      attendanceState(
        assignment,
        { sign_in_at: "2026-01-01T08:05:00.000Z", sign_out_at: "2026-01-01T16:00:00.000Z", sign_in_late: false },
        new Date("2026-01-01T17:00:00.000Z"),
      ),
    ).toBe("Shift complete");
  });
});

describe("manual attendance times", () => {
  const now = new Date("2026-01-01T10:00:00.000Z");

  it("allows past and current sign-out times", () => {
    expect(() =>
      assertManualAttendanceTimes({
        signInAt: null,
        signOutAt: "2026-01-01T09:59:00.000Z",
        now,
      }),
    ).not.toThrow();
    expect(() =>
      assertManualAttendanceTimes({
        signInAt: null,
        signOutAt: "2026-01-01T10:00:00.000Z",
        now,
      }),
    ).not.toThrow();
  });

  it("rejects a future sign-out time", () => {
    expect(() =>
      assertManualAttendanceTimes({
        signInAt: "2026-01-01T08:00:00.000Z",
        signOutAt: "2026-01-01T10:00:01.000Z",
        now,
      }),
    ).toThrow(/future/i);
    try {
      assertManualAttendanceTimes({
        signInAt: null,
        signOutAt: "2026-01-02T10:00:00.000Z",
        now,
      });
      throw new Error("expected validation to fail");
    } catch (err) {
      expect((err as { code?: string }).code).toBe("FUTURE_SIGN_OUT");
    }
  });

  it("keeps the empty and before-sign-in checks", () => {
    expect(() =>
      assertManualAttendanceTimes({ signInAt: null, signOutAt: null, now }),
    ).toThrow(/sign-in or sign-out/i);
    expect(() =>
      assertManualAttendanceTimes({
        signInAt: "2026-01-01T09:00:00.000Z",
        signOutAt: "2026-01-01T08:00:00.000Z",
        now,
      }),
    ).toThrow(/before sign-in/i);
  });
});

describe("QR content helpers", () => {
  it("extracts the token from a deep link or a bare token", () => {
    expect(
      extractQrToken("https://locum-booking.netlify.app/app/attendance?qr=abc.def.ghi"),
    ).toBe("abc.def.ghi");
    expect(extractQrToken("abc.def.ghi")).toBe("abc.def.ghi");
    expect(extractQrToken("  https://example.test/app/attendance?qr=xyz  ")).toBe("xyz");
  });

  it("only allows syncing once the shift day has arrived in the hospital timezone", () => {
    const timezone = "Africa/Lagos"; // UTC+1
    // 23:30 UTC on 1 Jan is already 00:30 on 2 Jan in Lagos.
    const now = new Date("2026-01-01T23:30:00.000Z");
    expect(isShiftDayReached({ slotDate: "2026-01-01", timezone }, now)).toBe(true);
    expect(isShiftDayReached({ slotDate: "2026-01-02", timezone }, now)).toBe(true);
    expect(isShiftDayReached({ slotDate: "2026-01-03", timezone }, now)).toBe(false);
    // Earlier the same UTC evening, 2 Jan is still in the future in Lagos.
    expect(
      isShiftDayReached(
        { slotDate: "2026-01-02", timezone },
        new Date("2026-01-01T22:30:00.000Z"),
      ),
    ).toBe(false);
  });
});

describe("desk auth helpers", () => {
  it("hashes and verifies desk secrets", () => {
    const hash = hashDeviceSecret("device-secret-123");
    expect(hash).not.toContain("device-secret-123");
    expect(verifyDeviceSecret("device-secret-123", hash)).toBe(true);
    expect(verifyDeviceSecret("wrong-secret", hash)).toBe(false);
  });

  it("issues and verifies fresh QR tokens", async () => {
    const issued = await issueDeskQrToken({
      deviceId: "11111111-1111-1111-1111-111111111111",
      hospitalId: "22222222-2222-2222-2222-222222222222",
      name: "Reception tablet",
    });
    const decoded = await verifyDeskQrToken(issued.token);
    expect(decoded.deviceId).toBe("11111111-1111-1111-1111-111111111111");
    expect(decoded.hospitalId).toBe("22222222-2222-2222-2222-222222222222");
    expect(issued.refreshInMs).toBe(20_000);
  });
});
