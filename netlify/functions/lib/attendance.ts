import { audit } from "./audit.js";
import { many, one, tx } from "./db.js";
import { HttpError } from "./http.js";

type QueryClient = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[] }>;
};

export type AssignmentRow = {
  id: string;
  slot_id: string;
  staff_id: string;
  status: string;
  roster_id: string;
  start_at: string;
  end_at: string;
  pay_ngn: number;
  slot_date: string;
  roster_name: string;
  unit_name: string;
  hospital_id: string;
  hospital_name: string;
  grace_minutes: number;
  staff_name: string;
};

export type AttendanceRow = {
  id: string;
  sign_in_at: string | null;
  sign_out_at: string | null;
  sign_in_late: boolean | null;
  flagged: boolean;
  flag_reason: string | null;
  note: string | null;
};

type ShiftRow = AssignmentRow & {
  sign_in_at: string | null;
  sign_out_at: string | null;
  sign_in_late: boolean | null;
  flagged: boolean;
};

export type DeskShift = {
  assignmentId: string;
  staffName: string;
  unitName: string;
  rosterName: string;
  startTime: string;
  endTime: string;
  slotDate: string;
  payNgn: number;
  status: string;
  state: string;
  signInAt: string | null;
  signOutAt: string | null;
  signInLate: boolean | null;
  flagged: boolean;
};

export type DeskFeedItem = {
  eventType: "sign_in" | "sign_out";
  eventAt: string;
  staffName: string;
  unitName: string;
  rosterName: string;
  late: boolean;
  method: string | null;
  deviceName: string | null;
};

export type RosterAttendanceItem = DeskShift & {
  staffId: string;
  manualEnteredByName: string | null;
  manualEnteredDeviceName: string | null;
  manualReason: string | null;
  manualApprovedAt: string | null;
  manualApprovedByName: string | null;
};

export type ScanResult = {
  action: "sign_in" | "sign_out";
  at: string;
  late: boolean;
  assignment: {
    id: string;
    staffName: string;
    unitName: string;
    rosterName: string;
    startTime: string;
    endTime: string;
  };
};

function toIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function queryOne<T>(
  client: QueryClient,
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const result = await client.query(text, params);
  return (result.rows[0] as T | undefined) ?? null;
}

function isLate(startAt: string, graceMinutes: number, at: Date): boolean {
  const graceMs = Math.max(0, graceMinutes) * 60_000;
  return at.getTime() > new Date(startAt).getTime() + graceMs;
}

/**
 * Manual attendance must describe something that already happened: a future
 * sign-out time is never valid (at most "now" is allowed).
 */
export function assertManualAttendanceTimes(input: {
  signInAt: string | null;
  signOutAt: string | null;
  now?: Date;
}): void {
  if (!input.signInAt && !input.signOutAt) {
    throw new HttpError(400, "Enter a sign-in or sign-out time.", "VALIDATION_ERROR");
  }
  if (
    input.signInAt &&
    input.signOutAt &&
    new Date(input.signOutAt).getTime() < new Date(input.signInAt).getTime()
  ) {
    throw new HttpError(400, "Sign-out cannot be before sign-in.", "VALIDATION_ERROR");
  }
  if (input.signOutAt) {
    const now = input.now ?? new Date();
    if (new Date(input.signOutAt).getTime() > now.getTime()) {
      throw new HttpError(
        400,
        "Sign-out time cannot be in the future. The latest allowed time is now.",
        "FUTURE_SIGN_OUT",
      );
    }
  }
}

export function attendanceState(
  assignment: Pick<AssignmentRow, "status" | "start_at" | "grace_minutes">,
  attendance: Pick<AttendanceRow, "sign_in_at" | "sign_out_at" | "sign_in_late"> | null,
  now: Date = new Date(),
): string {
  if (assignment.status === "no_show") return "No-show";
  if (attendance?.sign_out_at) return "Shift complete";
  if (attendance?.sign_in_at) {
    return attendance.sign_in_late ? "On duty · arrived late" : "On duty · on time";
  }

  const startMs = new Date(assignment.start_at).getTime();
  const graceMs = Math.max(0, assignment.grace_minutes) * 60_000;
  if (now.getTime() < startMs) return "Upcoming";
  if (now.getTime() <= startMs + graceMs) return "Grace period";
  return "Not arrived · overdue";
}

async function loadAssignment(
  client: QueryClient,
  assignmentId: string,
): Promise<AssignmentRow> {
  const row = await queryOne<AssignmentRow>(
    client,
    `select a.id, a.slot_id, a.staff_id, a.status,
            s.roster_id, s.start_at, s.end_at, s.pay_ngn, s.slot_date::text as slot_date,
            r.name as roster_name, u.name as unit_name,
            h.id as hospital_id, h.name as hospital_name, h.grace_minutes,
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

async function loadAttendance(
  client: QueryClient,
  assignmentId: string,
): Promise<AttendanceRow | null> {
  const row = await queryOne<AttendanceRow>(
    client,
    `select id, sign_in_at, sign_out_at, sign_in_late, flagged, flag_reason, note
     from attendance where assignment_id = $1`,
    [assignmentId],
  );
  if (!row) return null;
  return {
    ...row,
    sign_in_at: toIso(row.sign_in_at),
    sign_out_at: toIso(row.sign_out_at),
  };
}

async function ensurePayment(
  client: QueryClient,
  assignment: AssignmentRow,
): Promise<void> {
  await client.query(
    `insert into payments
       (assignment_id, hospital_id, roster_id, staff_id, amount_ngn, status)
     values ($1, $2, $3, $4, $5, 'pending')
     on conflict (assignment_id) do nothing`,
    [
      assignment.id,
      assignment.hospital_id,
      assignment.roster_id,
      assignment.staff_id,
      assignment.pay_ngn,
    ],
  );
}

function scanSummary(assignment: AssignmentRow): ScanResult["assignment"] {
  return {
    id: assignment.id,
    staffName: assignment.staff_name,
    unitName: assignment.unit_name,
    rosterName: assignment.roster_name,
    startTime: toIso(assignment.start_at) ?? "",
    endTime: toIso(assignment.end_at) ?? "",
  };
}

export async function findEligibleAssignments(
  staffId: string,
  assignmentId?: string | null,
): Promise<AssignmentRow[]> {
  const rows = await many<AssignmentRow>(
    `select a.id, a.slot_id, a.staff_id, a.status,
            s.roster_id, s.start_at, s.end_at, s.pay_ngn, s.slot_date::text as slot_date,
            r.name as roster_name, u.name as unit_name,
            h.id as hospital_id, h.name as hospital_name, h.grace_minutes,
            st.full_name as staff_name
     from assignments a
     join slots s on s.id = a.slot_id
     join rosters r on r.id = s.roster_id
     join units u on u.id = s.unit_id
     join hospitals h on h.id = r.hospital_id
     join staff st on st.id = a.staff_id
     left join attendance at on at.assignment_id = a.id
     where a.staff_id = $1
       and a.status in ('booked','checked_in')
       and at.sign_out_at is null
       and s.slot_date <= (current_timestamp at time zone h.timezone)::date
       and ($2::uuid is null or a.id = $2::uuid)
     order by s.start_at asc`,
    [staffId, assignmentId ?? null],
  );
  return rows;
}

export async function recordQrScan(input: {
  assignmentId: string;
  deviceId: string;
  hospitalId: string;
  now?: Date;
}): Promise<ScanResult> {
  const now = input.now ?? new Date();
  return tx(async (client) => {
    const assignment = await loadAssignment(client, input.assignmentId);
    if (assignment.hospital_id !== input.hospitalId) {
      throw new HttpError(403, "That QR code is for another hospital.", "FORBIDDEN");
    }
    if (!["booked", "checked_in"].includes(assignment.status)) {
      throw new HttpError(409, "This shift is not ready for attendance sync.", "INVALID_STATE");
    }

    const attendance = await loadAttendance(client, input.assignmentId);
    if (attendance?.sign_out_at) {
      throw new HttpError(409, "This shift is already complete.", "INVALID_STATE");
    }
    const at = now.toISOString();

    if (!attendance?.sign_in_at) {
      const late = isLate(assignment.start_at, assignment.grace_minutes, now);
      await client.query(
        `insert into attendance
           (assignment_id, sign_in_at, sign_in_method, sign_in_device, sign_in_late)
         values ($1, $2, 'qr', $3, $4)
         on conflict (assignment_id) do update
           set sign_in_at = excluded.sign_in_at,
               sign_in_method = 'qr',
               sign_in_device = excluded.sign_in_device,
               sign_in_late = excluded.sign_in_late`,
        [assignment.id, at, input.deviceId, late],
      );
      await client.query(
        "update assignments set status = 'checked_in' where id = $1",
        [assignment.id],
      );
      await audit(
        {
          hospitalId: assignment.hospital_id,
          actorStaffId: assignment.staff_id,
          action: "attendance.sign_in",
          entity: "attendance",
          entityId: assignment.id,
          details: { method: "qr", deviceId: input.deviceId, late },
        },
        client,
      );
      return { action: "sign_in", at, late, assignment: scanSummary(assignment) };
    }

    await client.query(
      `update attendance
       set sign_out_at = $2, sign_out_method = 'qr', sign_out_device = $3
       where assignment_id = $1`,
      [assignment.id, at, input.deviceId],
    );
    await client.query(
      "update assignments set status = 'completed' where id = $1",
      [assignment.id],
    );
    await ensurePayment(client, assignment);
    await audit(
      {
        hospitalId: assignment.hospital_id,
        actorStaffId: assignment.staff_id,
        action: "attendance.sign_out",
        entity: "attendance",
        entityId: assignment.id,
        details: { method: "qr", deviceId: input.deviceId },
      },
      client,
    );
    return {
      action: "sign_out",
      at,
      late: Boolean(attendance.sign_in_late),
      assignment: scanSummary(assignment),
    };
  });
}

export async function recordManualAttendance(input: {
  assignmentId: string;
  signInAt: string | null;
  signOutAt: string | null;
  note: string | null;
  actorStaffId: string | null;
  actorDeviceId: string | null;
  expectedHospitalId?: string | null;
  now?: Date;
}): Promise<ScanResult> {
  assertManualAttendanceTimes({
    signInAt: input.signInAt,
    signOutAt: input.signOutAt,
    now: input.now,
  });

  return tx(async (client) => {
    const assignment = await loadAssignment(client, input.assignmentId);
    if (
      input.expectedHospitalId &&
      assignment.hospital_id !== input.expectedHospitalId
    ) {
      throw new HttpError(403, "That shift belongs to another hospital.", "FORBIDDEN");
    }
    if (!["booked", "checked_in", "completed"].includes(assignment.status)) {
      throw new HttpError(409, "This shift cannot be edited manually.", "INVALID_STATE");
    }

    const attendance = await loadAttendance(client, input.assignmentId);
    const signInLate = input.signInAt
      ? isLate(assignment.start_at, assignment.grace_minutes, new Date(input.signInAt))
      : null;
    const at = input.signOutAt ?? input.signInAt ?? new Date().toISOString();

    if (attendance) {
      await client.query(
        `update attendance
         set sign_in_at = coalesce($2::timestamptz, sign_in_at),
             sign_in_method = case when $2::timestamptz is not null then 'manual'::scan_method else sign_in_method end,
             sign_in_device = case when $2::timestamptz is not null and $3::uuid is not null then $3::uuid::text else sign_in_device end,
             sign_in_late = coalesce($4::boolean, sign_in_late),
             sign_out_at = coalesce($5::timestamptz, sign_out_at),
             sign_out_method = case when $5::timestamptz is not null then 'manual'::scan_method else sign_out_method end,
             sign_out_device = case when $5::timestamptz is not null and $3::uuid is not null then $3::uuid::text else sign_out_device end,
             flagged = true,
             flag_reason = 'manual entry',
             manual_entered_by = coalesce($6::uuid, manual_entered_by),
             manual_entered_device = coalesce($3::uuid, manual_entered_device),
             manual_reason = coalesce($7, manual_reason),
             manual_approved_by = null,
             manual_approved_at = null,
             note = coalesce($7, note)
         where assignment_id = $1`,
        [
          assignment.id,
          input.signInAt,
          input.actorDeviceId,
          signInLate,
          input.signOutAt,
          input.actorStaffId,
          input.note,
        ],
      );
    } else {
      await client.query(
        `insert into attendance
           (assignment_id, sign_in_at, sign_in_method, sign_in_device, sign_in_late,
            sign_out_at, sign_out_method, sign_out_device, flagged, flag_reason,
            manual_entered_by, manual_entered_device, manual_reason, note)
         values ($1, $2::timestamptz, case when $2::timestamptz is null then null else 'manual'::scan_method end,
                 case when $2::timestamptz is null then null else $3::uuid::text end, $4,
                 $5::timestamptz, case when $5::timestamptz is null then null else 'manual'::scan_method end,
                 case when $5::timestamptz is null then null else $3::uuid::text end, true, 'manual entry',
                 $6::uuid, $7::uuid, $8, $8)
         on conflict (assignment_id) do nothing`,
        [
          assignment.id,
          input.signInAt,
          input.actorDeviceId,
          signInLate,
          input.signOutAt,
          input.actorStaffId,
          input.actorDeviceId,
          input.note,
        ],
      );
    }

    const action = input.signOutAt ? "sign_out" : "sign_in";
    if (input.signOutAt) {
      await client.query(
        "update assignments set status = 'completed' where id = $1",
        [assignment.id],
      );
      await ensurePayment(client, assignment);
    } else if (input.signInAt) {
      await client.query(
        "update assignments set status = 'checked_in' where id = $1",
        [assignment.id],
      );
    }

    const resetPayments = await client.query(
      `update payments
       set status = 'pending', confirmed_by = null, confirmed_at = null,
           paid_by = null, paid_at = null
       where assignment_id = $1 and status = 'confirmed'
       returning id`,
      [assignment.id],
    );
    if (resetPayments.rows.length > 0) {
      await audit(
        {
          hospitalId: assignment.hospital_id,
          actorStaffId: input.actorStaffId,
          action: "payment.reset_after_manual_edit",
          entity: "payment",
          entityId: String(resetPayments.rows[0].id),
          details: {
            from: "confirmed",
            to: "pending",
            note: input.note,
            assignmentId: assignment.id,
          },
        },
        client,
      );
    }

    await audit(
      {
        hospitalId: assignment.hospital_id,
        actorStaffId: input.actorStaffId,
        action: "attendance.manual",
        entity: "attendance",
        entityId: assignment.id,
        details: {
          action,
          signInAt: input.signInAt,
          signOutAt: input.signOutAt,
          actorDeviceId: input.actorDeviceId,
        },
      },
      client,
    );

    return {
      action,
      at,
      late: Boolean(signInLate),
      assignment: scanSummary(assignment),
    };
  });
}

export async function approveManualAttendance(input: {
  assignmentId: string;
  actorStaffId: string;
}): Promise<{ approvedAt: string | null }> {
  return tx(async (client) => {
    const row = await queryOne<{
      id: string;
      hospital_id: string;
      staff_name: string;
      manual_approved_at: string | null;
    }>(
      client,
      `select at.id, at.manual_approved_at, h.id as hospital_id, st.full_name as staff_name
       from attendance at
       join assignments a on a.id = at.assignment_id
       join slots s on s.id = a.slot_id
       join rosters r on r.id = s.roster_id
       join hospitals h on h.id = r.hospital_id
       join staff st on st.id = a.staff_id
       where at.assignment_id = $1
         and (at.sign_in_method = 'manual' or at.sign_out_method = 'manual')
       for update of at`,
      [input.assignmentId],
    );
    if (!row) {
      throw new HttpError(
        404,
        "Manual attendance not found.",
        "MANUAL_ATTENDANCE_NOT_FOUND",
      );
    }
    if (row.manual_approved_at) {
      return { approvedAt: toIso(row.manual_approved_at) };
    }

    const updated = await queryOne<{ manual_approved_at: string }>(
      client,
      `update attendance
       set manual_approved_by = $2, manual_approved_at = now()
       where id = $1
       returning manual_approved_at`,
      [row.id, input.actorStaffId],
    );

    await audit(
      {
        hospitalId: row.hospital_id,
        actorStaffId: input.actorStaffId,
        action: "attendance.manual_approve",
        entity: "attendance",
        entityId: row.id,
        details: {
          assignmentId: input.assignmentId,
          staffName: row.staff_name,
          from: null,
          to: "approved",
        },
      },
      client,
    );

    return { approvedAt: toIso(updated?.manual_approved_at ?? null) };
  });
}

function toDeskShift(row: ShiftRow, now: Date): DeskShift {
  const attendance = row.sign_in_at || row.sign_out_at || row.sign_in_late !== null || row.flagged
    ? {
        sign_in_at: row.sign_in_at,
        sign_out_at: row.sign_out_at,
        sign_in_late: row.sign_in_late,
      }
    : null;
  const assignment = {
    status: row.status,
    start_at: row.start_at,
    grace_minutes: row.grace_minutes,
  };

  return {
    assignmentId: row.id,
    staffName: row.staff_name,
    unitName: row.unit_name,
    rosterName: row.roster_name,
    startTime: toIso(row.start_at) ?? "",
    endTime: toIso(row.end_at) ?? "",
    slotDate: String(row.slot_date),
    payNgn: row.pay_ngn,
    status: row.status,
    state: attendanceState(assignment, attendance, now),
    signInAt: toIso(row.sign_in_at),
    signOutAt: toIso(row.sign_out_at),
    signInLate: row.sign_in_late,
    flagged: Boolean(row.flagged),
  };
}

export async function listDeskShifts(hospitalId: string): Promise<DeskShift[]> {
  const rows = await many<ShiftRow>(
    `select a.id, a.slot_id, a.staff_id, a.status,
            s.roster_id, s.start_at, s.end_at, s.pay_ngn, s.slot_date::text as slot_date,
            r.name as roster_name, u.name as unit_name,
            h.id as hospital_id, h.name as hospital_name, h.grace_minutes,
            st.full_name as staff_name,
            at.sign_in_at, at.sign_out_at, at.sign_in_late, coalesce(at.flagged, false) as flagged
     from assignments a
     join slots s on s.id = a.slot_id
     join rosters r on r.id = s.roster_id
     join units u on u.id = s.unit_id
     join hospitals h on h.id = r.hospital_id
     join staff st on st.id = a.staff_id
     left join attendance at on at.assignment_id = a.id
     where h.id = $1
       and a.status in ('booked','checked_in','completed','no_show')
       and s.slot_date = (current_timestamp at time zone h.timezone)::date
     order by s.start_at asc, st.full_name asc`,
    [hospitalId],
  );
  const now = new Date();
  return rows.map((row) => toDeskShift(row, now));
}

type FeedRow = {
  event_type: string;
  event_at: string;
  staff_name: string;
  unit_name: string;
  roster_name: string;
  late: boolean | null;
  method: string | null;
  device_name: string | null;
};

export async function listDeskFeed(hospitalId: string): Promise<DeskFeedItem[]> {
  const rows = await many<FeedRow>(
    `with events as (
       select 'sign_in'::text as event_type, at.sign_in_at as event_at,
              st.full_name as staff_name, u.name as unit_name, r.name as roster_name,
              at.sign_in_late as late, at.sign_in_method::text as method,
              coalesce(dd.name, at.sign_in_device) as device_name
       from attendance at
       join assignments a on a.id = at.assignment_id
       join slots s on s.id = a.slot_id
       join rosters r on r.id = s.roster_id
       join units u on u.id = s.unit_id
       join hospitals h on h.id = r.hospital_id
       join staff st on st.id = a.staff_id
       left join desk_devices dd on dd.id::text = at.sign_in_device
       where h.id = $1 and at.sign_in_at is not null
         and s.slot_date = (current_timestamp at time zone h.timezone)::date
       union all
       select 'sign_out'::text as event_type, at.sign_out_at as event_at,
              st.full_name as staff_name, u.name as unit_name, r.name as roster_name,
              false as late, at.sign_out_method::text as method,
              coalesce(dd.name, at.sign_out_device) as device_name
       from attendance at
       join assignments a on a.id = at.assignment_id
       join slots s on s.id = a.slot_id
       join rosters r on r.id = s.roster_id
       join units u on u.id = s.unit_id
       join hospitals h on h.id = r.hospital_id
       join staff st on st.id = a.staff_id
       left join desk_devices dd on dd.id::text = at.sign_out_device
       where h.id = $1 and at.sign_out_at is not null
         and s.slot_date = (current_timestamp at time zone h.timezone)::date
     )
     select * from events order by event_at desc limit 50`,
    [hospitalId],
  );

  return rows.map((row) => ({
    eventType: row.event_type === "sign_out" ? "sign_out" : "sign_in",
    eventAt: toIso(row.event_at) ?? "",
    staffName: row.staff_name,
    unitName: row.unit_name,
    rosterName: row.roster_name,
    late: Boolean(row.late),
    method: row.method,
    deviceName: row.device_name,
  }));
}

type RosterAttendanceRow = ShiftRow & {
  staff_id: string;
  manual_entered_by_name: string | null;
  manual_entered_device_name: string | null;
  manual_reason: string | null;
  manual_approved_at: string | null;
  manual_approved_by_name: string | null;
};

export async function listRosterAttendance(
  rosterId: string,
  range: { from: string; to: string },
): Promise<RosterAttendanceItem[]> {
  const rows = await many<RosterAttendanceRow>(
    `select a.id, a.slot_id, a.staff_id, a.status,
            s.roster_id, s.start_at, s.end_at, s.pay_ngn, s.slot_date::text as slot_date,
            r.name as roster_name, u.name as unit_name,
            h.id as hospital_id, h.name as hospital_name, h.grace_minutes,
            st.full_name as staff_name,
            at.sign_in_at, at.sign_out_at, at.sign_in_late, coalesce(at.flagged, false) as flagged,
            at.manual_reason, at.manual_approved_at,
            ab.full_name as manual_entered_by_name, dd.name as manual_entered_device_name,
            aa.full_name as manual_approved_by_name
     from assignments a
     join slots s on s.id = a.slot_id
     join rosters r on r.id = s.roster_id
     join units u on u.id = s.unit_id
     join hospitals h on h.id = r.hospital_id
     join staff st on st.id = a.staff_id
     left join attendance at on at.assignment_id = a.id
     left join staff ab on ab.id = at.manual_entered_by
     left join staff aa on aa.id = at.manual_approved_by
     left join desk_devices dd on dd.id = at.manual_entered_device
      where s.roster_id = $1
        and s.slot_date >= $2::date
        and s.slot_date <= $3::date
        and a.status in ('booked','checked_in','completed','no_show')
      order by s.slot_date desc, s.start_at asc, st.full_name asc`,
    [rosterId, range.from, range.to],

  );
  const now = new Date();
  return rows.map((row) => ({
    ...toDeskShift(row, now),
    staffId: row.staff_id,
    manualEnteredByName: row.manual_entered_by_name,
    manualEnteredDeviceName: row.manual_entered_device_name,
    manualReason: row.manual_reason,
    manualApprovedAt: toIso(row.manual_approved_at),
    manualApprovedByName: row.manual_approved_by_name,
  }));
}

export async function loadAttendanceSummary(assignmentId: string): Promise<{
  signInAt: string | null;
  signOutAt: string | null;
  signInLate: boolean | null;
  flagged: boolean;
} | null> {
  const row = await one<AttendanceRow>(
    `select id, sign_in_at, sign_out_at, sign_in_late, flagged, flag_reason, note
     from attendance where assignment_id = $1`,
    [assignmentId],
  );
  if (!row) return null;
  return {
    signInAt: toIso(row.sign_in_at),
    signOutAt: toIso(row.sign_out_at),
    signInLate: row.sign_in_late,
    flagged: Boolean(row.flagged),
  };
}
