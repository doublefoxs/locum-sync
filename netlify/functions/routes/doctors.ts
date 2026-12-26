import { z } from "zod";
import { many, one, tx } from "../lib/db.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import { requireRosterAdmin, resolveStaff } from "../lib/permissions.js";
import { audit } from "../lib/audit.js";
import { appBaseUrl } from "../lib/env.js";
import { emailDoctorInvite } from "../lib/email.js";
import {
  summarizeDoctorShifts,
  type DoctorShiftLike,
} from "../../../src/lib/doctors.js";
import { loadSlot } from "./slots.js";

const LIVE_STATUSES =
  "('booked','pending_reconfirmation','checked_in','completed','no_show')";
const INVITE_DAYS = 14;

type PersonRow = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  profession_code: string | null;
  is_placeholder: boolean;
  invite_pending: boolean;
};

type ShiftRow = {
  assignment_id: string;
  slot_id: string;
  staff_id: string;
  status: string;
  slot_date: string;
  start_at: string | Date;
  end_at: string | Date;
  pay_ngn: number;
  unit_name: string;
};

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function shiftFromRow(row: ShiftRow): DoctorShiftLike & {
  assignmentId: string;
  slotId: string;
  unitName: string;
  slotDate: string;
  endAt: string;
} {
  return {
    assignmentId: row.assignment_id,
    slotId: row.slot_id,
    unitName: row.unit_name,
    slotDate: row.slot_date,
    startAt: toIso(row.start_at),
    endAt: toIso(row.end_at),
    status: row.status,
    payNgn: row.pay_ngn,
  };
}

export async function searchDoctors(
  req: Request,
  rosterId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  await requireRosterAdmin(staff.id, rosterId);

  const url = new URL(req.url);
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 80);

  const people = await many<PersonRow>(
    `select st.id, st.full_name, st.email, st.phone, st.profession_code,
            st.is_placeholder,
            (st.invite_token is not null and st.invite_accepted_at is null) as invite_pending
     from staff st
     where st.id in (
       select ra.staff_id from roster_access ra where ra.roster_id = $1
       union
       select a.staff_id
       from assignments a
       join slots s on s.id = a.slot_id
       where s.roster_id = $1
     )
       and (
         $2 = ''
         or st.full_name ilike '%' || $2 || '%'
         or coalesce(st.email, '') ilike '%' || $2 || '%'
       )
     order by st.full_name
     limit 200`,
    [rosterId, query],
  );

  const ids = people.map((person) => person.id);
  const shifts = ids.length
    ? await many<ShiftRow>(
        `select a.id as assignment_id, a.slot_id, a.staff_id, a.status,
                s.slot_date::text as slot_date, s.start_at, s.end_at,
                s.pay_ngn, u.name as unit_name
         from assignments a
         join slots s on s.id = a.slot_id
         join units u on u.id = s.unit_id
         where a.staff_id = any($1::uuid[])
           and s.roster_id = $2
           and a.status in ${LIVE_STATUSES}
         order by s.start_at desc`,
        [ids, rosterId],
      )
    : [];

  const staffShifts = new Map<string, ShiftRow[]>();
  for (const shift of shifts) {
    const list = staffShifts.get(shift.staff_id) ?? [];
    list.push(shift);
    staffShifts.set(shift.staff_id, list);
  }

  const doctors = people
    .map((person) => {
      const rows = staffShifts.get(person.id) ?? [];
      const mapped = rows.map(shiftFromRow);
      const summary = summarizeDoctorShifts(mapped);
      return {
        staffId: person.id,
        fullName: person.full_name,
        email: person.email,
        phone: person.phone,
        professionCode: person.profession_code,
        isPlaceholder: person.is_placeholder,
        invitePending: person.invite_pending,
        ...summary,
        shifts: mapped,
      };
    })
    .sort(
      (a, b) =>
        b.shiftCount - a.shiftCount || a.fullName.localeCompare(b.fullName),
    )
    .slice(0, 25);

  return json({ query, doctors });
}

const offRosterSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the doctor's full name.").max(120),
  email: z.string().trim().max(160).nullable().optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  professionCode: z.string().trim().max(60).nullable().optional(),
  professionOther: z.string().trim().max(120).nullable().optional(),
});

function cleanEmail(value: string | null | undefined): string | null {
  const email = (value ?? "").trim();
  if (!email) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "Enter a valid email address.", "VALIDATION_ERROR");
  }
  return email;
}

async function validateProfession(
  code: string | null,
  other: string | null,
): Promise<void> {
  if (!code) return;
  const profession = await one<{ code: string }>(
    "select code from professions where code = $1",
    [code],
  );
  if (!profession) {
    throw new HttpError(400, "Choose a valid profession.", "VALIDATION_ERROR");
  }
  if (code === "other" && !other) {
    throw new HttpError(
      400,
      "Please specify the doctor's profession.",
      "VALIDATION_ERROR",
    );
  }
}

export async function createOffRosterAssignment(
  req: Request,
  slotId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const actor = await resolveStaff(user);
  const slot = await loadSlot(slotId);
  await requireRosterAdmin(actor.id, slot.roster_id);

  if (slot.cancelled_at) {
    throw new HttpError(409, "This shift has been cancelled.", "SLOT_CANCELLED");
  }
  if (slot.is_draft) {
    throw new HttpError(
      409,
      "Publish this shift before adding a doctor.",
      "SLOT_DRAFT",
    );
  }

  const body = parseBody(offRosterSchema, await readJson(req));
  const email = cleanEmail(body.email);
  const phone = body.phone?.trim() || null;
  const professionCode = body.professionCode?.trim() || null;
  const professionOther = body.professionOther?.trim() || null;
  await validateProfession(professionCode, professionOther);

  const fill = await one<{ taken: number; capacity: number }>(
    "select taken, capacity from slot_fill where slot_id = $1",
    [slotId],
  );
  if (fill && Number(fill.taken) >= Number(fill.capacity)) {
    throw new HttpError(409, "This shift is already full.", "SLOT_FULL");
  }

  const result = await tx(async (client) => {
    let staffId: string | null = null;
    let reused = false;

    // Reuse an existing placeholder with the same email so capturing the same
    // doctor on several shifts keeps one profile and one invite link.
    if (email) {
      const existing = await client.query(
        `select id from staff
         where is_placeholder = true
           and invite_accepted_at is null
           and email is not null
           and lower(email) = lower($1)
         order by created_at
         limit 1`,
        [email],
      );
      if (existing.rows[0]) {
        staffId = String(existing.rows[0].id);
        reused = true;
      }
    }

    if (staffId) {
      await client.query(
        `update staff
         set full_name = coalesce(nullif($2, ''), full_name),
             email = coalesce($3, email),
             phone = coalesce($4, phone),
             profession_code = coalesce($5, profession_code),
             profession_other = coalesce($6, profession_other),
             updated_at = now()
         where id = $1`,
        [staffId, body.fullName, email, phone, professionCode, professionOther],
      );
    } else {
      const inserted = await client.query(
        `insert into staff
           (auth_user_id, full_name, email, phone, profession_code,
            profession_other, is_placeholder)
         values (null, $1, $2, $3, $4, $5, true)
         returning id`,
        [body.fullName, email, phone, professionCode, professionOther],
      );
      staffId = String(inserted.rows[0].id);
    }

    const existingAssignment = await client.query(
      `select id from assignments
       where slot_id = $1 and staff_id = $2
         and status in ${LIVE_STATUSES}
       limit 1`,
      [slotId, staffId],
    );
    if (existingAssignment.rows[0]) {
      return {
        staffId,
        assignmentId: String(existingAssignment.rows[0].id),
        reused,
      };
    }

    const assignment = await client.query(
      `insert into assignments (slot_id, staff_id, status, slot_version_confirmed)
       values ($1, $2, 'booked', $3)
       returning id`,
      [slotId, staffId, slot.version],
    );

    await audit(
      {
        hospitalId: slot.hospital_id,
        actorStaffId: actor.id,
        action: "assignment.off_roster",
        entity: "assignment",
        entityId: String(assignment.rows[0].id),
        details: {
          slotId,
          rosterId: slot.roster_id,
          staffId,
          fullName: body.fullName,
          email,
          reused,
        },
      },
      client,
    );

    return {
      staffId,
      assignmentId: String(assignment.rows[0].id),
      reused,
    };
  });

  return json({ ok: true, ...result }, { status: 201 });
}

type DoctorAssignmentRow = {
  id: string;
  slot_id: string;
  staff_id: string;
  status: string;
  roster_id: string;
  roster_name: string;
  hospital_id: string;
  hospital_name: string;
  timezone: string;
  slot_date: string;
  start_at: string | Date;
  unit_name: string;
  staff_name: string;
  staff_email: string | null;
  staff_phone: string | null;
  profession_code: string | null;
  profession_other: string | null;
  is_placeholder: boolean;
  invite_token: string | null;
  invite_accepted_at: string | null;
  invite_expires_at: string | null;
};

async function loadDoctorAssignment(
  assignmentId: string,
): Promise<DoctorAssignmentRow> {
  const row = await one<DoctorAssignmentRow>(
    `select a.id, a.slot_id, a.staff_id, a.status,
            s.roster_id, r.name as roster_name,
            h.id as hospital_id, h.name as hospital_name, h.timezone,
            s.slot_date::text as slot_date, s.start_at, u.name as unit_name,
            st.full_name as staff_name, st.email as staff_email,
            st.phone as staff_phone, st.profession_code, st.profession_other,
            st.is_placeholder, st.invite_token, st.invite_accepted_at,
            st.invite_expires_at
     from assignments a
     join slots s on s.id = a.slot_id
     join rosters r on r.id = s.roster_id
     join hospitals h on h.id = r.hospital_id
     join units u on u.id = s.unit_id
     join staff st on st.id = a.staff_id
     where a.id = $1`,
    [assignmentId],
  );
  if (!row) {
    throw new HttpError(404, "Shift claim not found.", "ASSIGNMENT_NOT_FOUND");
  }
  return row;
}

export async function updateOffRosterAssignment(
  req: Request,
  assignmentId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const actor = await resolveStaff(user);
  const assignment = await loadDoctorAssignment(assignmentId);
  await requireRosterAdmin(actor.id, assignment.roster_id);

  if (!assignment.is_placeholder || assignment.invite_accepted_at) {
    throw new HttpError(
      409,
      "This doctor already has a profile. Edit it from their account instead.",
      "DOCTOR_HAS_PROFILE",
    );
  }

  const body = parseBody(offRosterSchema, await readJson(req));
  const email = cleanEmail(body.email);
  const phone = body.phone?.trim() || null;
  const professionCode = body.professionCode?.trim() || null;
  const professionOther = body.professionOther?.trim() || null;
  await validateProfession(professionCode, professionOther);

  await one(
    `update staff
     set full_name = $2, email = $3, phone = $4,
         profession_code = $5, profession_other = $6, updated_at = now()
     where id = $1`,
    [
      assignment.staff_id,
      body.fullName,
      email,
      phone,
      professionCode,
      professionOther,
    ],
  );

  await audit({
    hospitalId: assignment.hospital_id,
    actorStaffId: actor.id,
    action: "assignment.off_roster.update",
    entity: "staff",
    entityId: assignment.staff_id,
    details: {
      assignmentId,
      slotId: assignment.slot_id,
      fullName: body.fullName,
      email,
    },
  });

  return json({ ok: true });
}

export async function inviteOffRosterAssignment(
  req: Request,
  assignmentId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const actor = await resolveStaff(user);
  const assignment = await loadDoctorAssignment(assignmentId);
  await requireRosterAdmin(actor.id, assignment.roster_id);

  if (!assignment.is_placeholder || assignment.invite_accepted_at) {
    throw new HttpError(
      409,
      "This doctor already has a profile, so there is nothing to invite.",
      "DOCTOR_HAS_PROFILE",
    );
  }

  const token =
    assignment.invite_token ?? crypto.randomUUID().replace(/-/g, "");
  const expiresAt = new Date(
    Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  await one(
    `update staff
     set invite_token = $2, invite_roster_id = $3,
         invite_sent_at = now(), invite_expires_at = $4, updated_at = now()
     where id = $1`,
    [assignment.staff_id, token, assignment.roster_id, expiresAt],
  );

  const count = await one<{ count: number }>(
    `select count(*)::int as count
     from assignments a
     join slots s on s.id = a.slot_id
     where a.staff_id = $1 and s.roster_id = $2
       and a.status in ${LIVE_STATUSES}`,
    [assignment.staff_id, assignment.roster_id],
  );

  const path = `/join/doctor/${token}`;
  const link = `${appBaseUrl()}${path}`;

  await emailDoctorInvite({
    to: assignment.staff_email,
    doctorName: assignment.staff_name,
    hospitalName: assignment.hospital_name,
    rosterName: assignment.roster_name,
    shiftCount: Number(count?.count ?? 0),
    link,
  });

  await audit({
    hospitalId: assignment.hospital_id,
    actorStaffId: actor.id,
    action: "assignment.off_roster.invite",
    entity: "staff",
    entityId: assignment.staff_id,
    details: {
      assignmentId,
      slotId: assignment.slot_id,
      rosterId: assignment.roster_id,
      emailed: Boolean(assignment.staff_email),
      expiresAt,
    },
  });

  return json({
    token,
    path,
    expiresAt,
    emailed: Boolean(assignment.staff_email),
  });
}
