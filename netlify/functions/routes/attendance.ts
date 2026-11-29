import { z } from "zod";
import { requireAuth } from "../lib/auth.js";
import {
  approveManualAttendance,
  findEligibleAssignments,
  listRosterAttendance,
  recordManualAttendance,
  recordQrScan,
} from "../lib/attendance.js";
import { one } from "../lib/db.js";
import { requireDeskSession, verifyDeskQrToken } from "../lib/deskAuth.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import { requireRosterAdmin, resolveStaff } from "../lib/permissions.js";
import { currentMonth, monthBounds } from "../lib/time.js";

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "Invalid id");
const isoDateTime = z.string().refine(
  (value) => !Number.isNaN(Date.parse(value)),
  "Enter a valid date and time.",
);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function isDateKey(value: string): boolean {
  if (!datePattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const scanSchema = z.object({
  qrToken: z.string().min(10, "Scan a valid desk QR code."),
  assignmentId: uuid.nullable().optional(),
});

const manualSchema = z.object({
  source: z.enum(["desk", "admin"]),
  assignmentId: uuid,
  signInAt: isoDateTime.nullable().optional(),
  signOutAt: isoDateTime.nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

export async function scanAttendance(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(scanSchema, await readJson(req));
  const qr = await verifyDeskQrToken(body.qrToken);

  let assignmentId = body.assignmentId ?? null;
  if (!assignmentId) {
    const eligible = await findEligibleAssignments(staff.id);
    if (eligible.length === 0) {
      throw new HttpError(409, "You have no shift ready to sync right now.", "NO_ELIGIBLE_SHIFT");
    }
    if (eligible.length > 1) {
      throw new HttpError(
        409,
        "Choose which shift you are syncing before scanning.",
        "ASSIGNMENT_REQUIRED",
      );
    }
    assignmentId = eligible[0].id;
  }

  const eligible = await findEligibleAssignments(staff.id, assignmentId);
  if (eligible.length === 0) {
    throw new HttpError(409, "That shift is not ready for attendance sync.", "INVALID_STATE");
  }

  const result = await recordQrScan({
    assignmentId,
    deviceId: qr.deviceId,
    hospitalId: qr.hospitalId,
  });
  return json(result);
}

export async function manualAttendance(req: Request): Promise<Response> {
  const body = parseBody(manualSchema, await readJson(req));
  const signInAt = body.signInAt ?? null;
  const signOutAt = body.signOutAt ?? null;
  if (!signInAt && !signOutAt) {
    throw new HttpError(400, "Enter a sign-in or sign-out time.", "VALIDATION_ERROR");
  }

  let actorStaffId: string | null = null;
  let actorDeviceId: string | null = null;
  let expectedHospitalId: string | null = null;

  if (body.source === "desk") {
    const session = await requireDeskSession(req);
    actorDeviceId = session.deviceId;
    expectedHospitalId = session.hospitalId;
  } else {
    const user = await requireAuth(req);
    const staff = await resolveStaff(user);
    const assignment = await one<{ roster_id: string }>(
      "select s.roster_id from assignments a join slots s on s.id = a.slot_id where a.id = $1",
      [body.assignmentId],
    );
    if (!assignment) {
      throw new HttpError(404, "Shift claim not found.", "ASSIGNMENT_NOT_FOUND");
    }
    await requireRosterAdmin(staff.id, assignment.roster_id);
    actorStaffId = staff.id;
  }

  const result = await recordManualAttendance({
    assignmentId: body.assignmentId,
    signInAt,
    signOutAt,
    note: body.note ?? null,
    actorStaffId,
    actorDeviceId,
    expectedHospitalId,
  });
  return json(result);
}

export async function approveAttendance(
  req: Request,
  assignmentId: string,
): Promise<Response> {
  if (!uuid.safeParse(assignmentId).success) {
    throw new HttpError(404, "Shift claim not found.", "ASSIGNMENT_NOT_FOUND");
  }
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const assignment = await one<{ roster_id: string }>(
    "select s.roster_id from assignments a join slots s on s.id = a.slot_id where a.id = $1",
    [assignmentId],
  );
  if (!assignment) {
    throw new HttpError(404, "Shift claim not found.", "ASSIGNMENT_NOT_FOUND");
  }
  await requireRosterAdmin(staff.id, assignment.roster_id);

  const result = await approveManualAttendance({
    assignmentId,
    actorStaffId: staff.id,
  });
  return json(result);
}

export async function getRosterAttendance(
  req: Request,
  rosterId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  await requireRosterAdmin(staff.id, rosterId);

  const url = new URL(req.url);
  const month = url.searchParams.get("month");
  const date = url.searchParams.get("date");
  let from = url.searchParams.get("from");
  let to = url.searchParams.get("to");

  if (date && !from && !to) {
    from = date;
    to = date;
  }

  if (month) {
    if (!/^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new HttpError(400, "Month must be YYYY-MM.", "VALIDATION_ERROR");
    }
    const bounds = monthBounds(month);
    from = bounds.from;
    to = bounds.to;
  }

  if (!from && !to) {
    const bounds = monthBounds(currentMonth());
    from = bounds.from;
    to = bounds.to;
  }

  if (!from || !to || !isDateKey(from) || !isDateKey(to)) {
    throw new HttpError(400, "from and to must be valid YYYY-MM-DD dates.", "VALIDATION_ERROR");
  }
  if (from > to) {
    throw new HttpError(400, "The date range is invalid.", "VALIDATION_ERROR");
  }

  const range = { from, to };
  return json({
    range,
    date: to,
    items: await listRosterAttendance(rosterId, range),
  });
}
