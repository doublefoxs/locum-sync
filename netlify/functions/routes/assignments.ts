import { many, one } from "../lib/db.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, json } from "../lib/http.js";
import {
  requireRosterAdmin,
  resolveStaff,
} from "../lib/permissions.js";
import { audit } from "../lib/audit.js";
import { notify } from "../lib/notifications.js";
import { emailSlotDropped, emailShiftCancelled } from "../lib/email.js";
import { displayDateTime } from "../lib/time.js";
import { releaseWindow, RELEASE_NOTICE_HOURS } from "../../../src/lib/release.js";

type AssignmentRow = {
  id: string;
  slot_id: string;
  staff_id: string;
  status: string;
  slot_version_confirmed: number | null;
  roster_id: string;
  roster_name: string;
  unit_name: string;
  hospital_id: string;
  start_at: string;
  slot_version: number;
  staff_name: string;
  staff_email: string | null;
  timezone: string;
};

async function loadAssignment(assignmentId: string): Promise<AssignmentRow> {
  const row = await one<AssignmentRow>(
    `select a.id, a.slot_id, a.staff_id, a.status, a.slot_version_confirmed,
            s.roster_id, r.name as roster_name, u.name as unit_name,
            h.id as hospital_id, h.timezone, s.start_at, s.version as slot_version,
            st.full_name as staff_name, st.email as staff_email
     from assignments a
     join slots s on s.id = a.slot_id
     join rosters r on r.id = s.roster_id
     join units u on u.id = s.unit_id
     join hospitals h on h.id = r.hospital_id
     join staff st on st.id = a.staff_id
     where a.id = $1`,
    [assignmentId],
  );
  if (!row) {
    throw new HttpError(404, "Shift claim not found.", "ASSIGNMENT_NOT_FOUND");
  }
  return row;
}

export async function reconfirmAssignment(
  req: Request,
  assignmentId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const assignment = await loadAssignment(assignmentId);

  if (assignment.staff_id !== staff.id) {
    throw new HttpError(403, "That is not your shift.", "FORBIDDEN");
  }
  if (assignment.status !== "pending_reconfirmation") {
    throw new HttpError(409, "This shift does not need reconfirmation.", "INVALID_STATE");
  }

  await one(
    `update assignments
     set status = 'booked', reconfirmed_at = now(),
         slot_version_confirmed = $2
     where id = $1`,
    [assignmentId, assignment.slot_version],
  );

  await audit({
    hospitalId: assignment.hospital_id,
    actorStaffId: staff.id,
    action: "assignment.reconfirm",
    entity: "assignment",
    entityId: assignmentId,
    details: {
      slotId: assignment.slot_id,
      rosterId: assignment.roster_id,
      version: assignment.slot_version,
    },
  });

  return json({ ok: true, status: "booked" });
}

export async function declineAssignment(
  req: Request,
  assignmentId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const assignment = await loadAssignment(assignmentId);

  if (assignment.staff_id !== staff.id) {
    throw new HttpError(403, "That is not your shift.", "FORBIDDEN");
  }
  if (assignment.status !== "pending_reconfirmation") {
    throw new HttpError(409, "This shift does not need a response.", "INVALID_STATE");
  }

  await one(
    `update assignments
     set status = 'released', released_at = now(), released_by = $2
     where id = $1`,
    [assignmentId, staff.id],
  );

  const admins = await many<{ staff_id: string }>(
    `select staff_id from roster_access
     where roster_id = $1 and role_on_roster = 'roster_admin' and status = 'active'`,
    [assignment.roster_id],
  );
  for (const admin of admins) {
    await notify(admin.staff_id, "slot_released", {
      slotId: assignment.slot_id,
      assignmentId,
      unitName: assignment.unit_name,
      rosterName: assignment.roster_name,
      staffName: staff.full_name,
      reason: "declined_reconfirmation",
    });
  }

  await audit({
    hospitalId: assignment.hospital_id,
    actorStaffId: staff.id,
    action: "assignment.decline",
    entity: "assignment",
    entityId: assignmentId,
    details: {
      slotId: assignment.slot_id,
      rosterId: assignment.roster_id,
      reason: "declined_reconfirmation",
    },
  });

  return json({ ok: true, status: "released" });
}

export async function cancelAssignment(
  req: Request,
  assignmentId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const assignment = await loadAssignment(assignmentId);

  if (assignment.staff_id !== staff.id) {
    throw new HttpError(403, "That is not your shift.", "FORBIDDEN");
  }
  if (!["booked", "pending_reconfirmation"].includes(assignment.status)) {
    throw new HttpError(409, "This shift cannot be cancelled.", "INVALID_STATE");
  }
  // Staff may release their own shift only strictly more than 48 hours before
  // it starts. Inside that window only a roster admin may change it.
  if (!releaseWindow(assignment.start_at).allowed) {
    throw new HttpError(
      400,
      `This shift starts within ${RELEASE_NOTICE_HOURS} hours, so only a roster admin can release it. Please speak with your roster admin.`,
      "NOTICE_TOO_SHORT",
    );
  }

  await one(
    `update assignments
     set status = 'cancelled', released_at = now(), released_by = $2
     where id = $1`,
    [assignmentId, staff.id],
  );

  // Tell the roster admins in the app and by email — this seat now needs cover.
  const adminContacts = await many<{
    staff_id: string;
    full_name: string;
    email: string | null;
  }>(
    `select ra.staff_id, st.full_name, st.email
     from roster_access ra
     join staff st on st.id = ra.staff_id
     where ra.roster_id = $1
       and ra.role_on_roster = 'roster_admin'
       and ra.status = 'active'`,
    [assignment.roster_id],
  );

  const whenLabel = displayDateTime(assignment.start_at, assignment.timezone);
  for (const admin of adminContacts) {
    await notify(admin.staff_id, "slot_released", {
      slotId: assignment.slot_id,
      assignmentId,
      unitName: assignment.unit_name,
      rosterName: assignment.roster_name,
      staffName: staff.full_name,
      reason: "staff_cancelled",
    });
    await emailSlotDropped({
      to: admin.email,
      staffName: staff.full_name,
      unitName: assignment.unit_name,
      rosterName: assignment.roster_name,
      whenLabel,
    });
  }

  await emailShiftCancelled({
    to: staff.email,
    staffName: staff.full_name,
    unitName: assignment.unit_name,
    rosterName: assignment.roster_name,
    whenLabel,
    reason: "staff_cancelled",
  });

  await audit({
    hospitalId: assignment.hospital_id,
    actorStaffId: staff.id,
    action: "assignment.cancel",
    entity: "assignment",
    entityId: assignmentId,
    details: {
      slotId: assignment.slot_id,
      rosterId: assignment.roster_id,
      reason: "staff_cancelled",
    },
  });

  return json({ ok: true, status: "cancelled" });
}

export async function releaseAssignment(
  req: Request,
  assignmentId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const assignment = await loadAssignment(assignmentId);
  await requireRosterAdmin(staff.id, assignment.roster_id);

  if (["released", "cancelled"].includes(assignment.status)) {
    throw new HttpError(409, "This claim has already been released.", "INVALID_STATE");
  }

  await one(
    `update assignments
     set status = 'released', released_at = now(), released_by = $2
     where id = $1`,
    [assignmentId, staff.id],
  );

  await notify(assignment.staff_id, "slot_released", {
    slotId: assignment.slot_id,
    assignmentId,
    unitName: assignment.unit_name,
    rosterName: assignment.roster_name,
    releasedByName: staff.full_name,
  });

  await emailShiftCancelled({
    to: assignment.staff_email,
    staffName: assignment.staff_name,
    unitName: assignment.unit_name,
    rosterName: assignment.roster_name,
    whenLabel: displayDateTime(assignment.start_at, assignment.timezone),
    reason: "released",
  });

  await audit({
    hospitalId: assignment.hospital_id,
    actorStaffId: staff.id,
    action: "assignment.release",
    entity: "assignment",
    entityId: assignmentId,
    details: {
      slotId: assignment.slot_id,
      rosterId: assignment.roster_id,
      staffId: assignment.staff_id,
    },
  });

  return json({ ok: true, status: "released" });
}
