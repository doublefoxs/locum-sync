import { many, one } from "../lib/db.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, json } from "../lib/http.js";
import {
  requireRosterAdmin,
  resolveStaff,
} from "../lib/permissions.js";
import { audit } from "../lib/audit.js";
import { notify } from "../lib/notifications.js";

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
};

async function loadAssignment(assignmentId: string): Promise<AssignmentRow> {
  const row = await one<AssignmentRow>(
    `select a.id, a.slot_id, a.staff_id, a.status, a.slot_version_confirmed,
            s.roster_id, r.name as roster_name, u.name as unit_name,
            h.id as hospital_id, s.start_at, s.version as slot_version,
            st.full_name as staff_name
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
  if (new Date(assignment.start_at).getTime() - Date.now() <= 24 * 60 * 60 * 1000) {
    throw new HttpError(
      400,
      "Shifts can only be cancelled more than 24 hours before they start.",
      "CANCEL_WINDOW_CLOSED",
    );
  }

  await one(
    `update assignments
     set status = 'cancelled', released_at = now(), released_by = $2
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
      reason: "staff_cancelled",
    });
  }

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
