import { describe, expect, it } from "vitest";
import { attendanceState } from "../netlify/functions/lib/attendance.js";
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
