import { z } from "zod";
import { many, one, tx } from "../lib/db.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import { getAccess, isAnyAdmin, resolveStaff } from "../lib/permissions.js";
import { isLaunchRoster, launchRosterSlugs } from "../lib/env.js";
import { applyProfileUpdate, profileSchema } from "../lib/profile.js";
import { notify } from "../lib/notifications.js";
import { emailAccessGranted, emailAccessRequested } from "../lib/email.js";
import { audit } from "../lib/audit.js";
import { doctorInviteState } from "../../../src/lib/doctors.js";

type HospitalRow = {
  id: string;
  name: string;
  slug: string;
  invite_slug: string;
  invite_active: boolean;
  timezone: string;
};

type RosterRow = {
  id: string;
  hospital_id: string;
  name: string;
  slug: string;
  invite_slug: string;
  invite_active: boolean;
  profession_codes: string[];
};

type InviteInfo = {
  hospital: HospitalRow;
  rosters: RosterRow[];
  selectedRosterId: string | null;
};

async function loadInvite(
  hospitalInviteSlug: string,
  rosterSlug?: string,
): Promise<InviteInfo> {
  let hospital = await one<HospitalRow>(
    `select id, name, slug, invite_slug, invite_active, timezone
     from hospitals where invite_slug = $1`,
    [hospitalInviteSlug],
  );

  let rosterByInvite: RosterRow | null = null;
  if (!hospital) {
    rosterByInvite = await one<RosterRow>(
      `select id, hospital_id, name, slug, invite_slug, invite_active, profession_codes
       from rosters where invite_slug = $1 and archived_at is null`,
      [hospitalInviteSlug],
    );
    if (rosterByInvite) {
      hospital = await one<HospitalRow>(
        `select id, name, slug, invite_slug, invite_active, timezone
         from hospitals where id = $1`,
        [rosterByInvite.hospital_id],
      );
    }
  }

  if (!hospital) {
    throw new HttpError(404, "Invite link not found.", "INVITE_NOT_FOUND");
  }

  let rosters = await many<RosterRow>(
    `select id, hospital_id, name, slug, invite_slug, invite_active, profession_codes
     from rosters
     where hospital_id = $1
       and archived_at is null
       and slug = any($2::text[])
     order by name`,
    [hospital.id, launchRosterSlugs()],
  );

  if (rosterSlug) {
    rosters = rosters.filter((roster) => roster.slug === rosterSlug);
  } else if (rosterByInvite) {
    rosters = rosters.filter((roster) => roster.id === rosterByInvite.id);
  }

  rosters = rosters.filter((roster) => isLaunchRoster(roster.slug));

  if (rosters.length === 0) {
    throw new HttpError(404, "Invite link not found.", "INVITE_NOT_FOUND");
  }

  return {
    hospital,
    rosters,
    selectedRosterId: rosterSlug || rosterByInvite ? rosters[0]?.id ?? null : null,
  };
}

function publicInvite(info: InviteInfo) {
  return {
    hospital: {
      name: info.hospital.name,
      slug: info.hospital.slug,
      inviteSlug: info.hospital.invite_slug,
      inviteActive: info.hospital.invite_active,
      timezone: info.hospital.timezone,
    },
    rosters: info.rosters.map((roster) => ({
      id: roster.id,
      name: roster.name,
      slug: roster.slug,
      inviteSlug: roster.invite_slug,
      inviteActive: roster.invite_active,
      professionCodes: roster.profession_codes,
    })),
    selectedRosterId: info.selectedRosterId,
  };
}

export async function getInvite(
  _req: Request,
  hospitalInviteSlug: string,
  rosterSlug?: string,
): Promise<Response> {
  const info = await loadInvite(hospitalInviteSlug, rosterSlug);
  return json(publicInvite(info));
}

const joinSchema = profileSchema.extend({
  rosterId: z.string().regex(/^[0-9a-f-]{36}$/i).optional(),
  bank_name: z.string().trim().min(1).max(120),
  account_number: z.string().trim().min(1).max(40),
  account_name: z.string().trim().min(1).max(120),
});

export async function joinInvite(
  req: Request,
  hospitalInviteSlug: string,
  rosterSlug?: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(joinSchema, await readJson(req));

  if (!body.nysc_status) {
    throw new HttpError(400, "NYSC status is required.", "VALIDATION_ERROR");
  }

  const info = await loadInvite(hospitalInviteSlug, rosterSlug);
  const roster = rosterSlug
    ? info.rosters[0]
    : info.rosters.find((item) => item.id === body.rosterId);

  if (!roster) {
    throw new HttpError(400, "Choose a roster to join.", "ROSTER_REQUIRED");
  }
  if (!info.hospital.invite_active || !roster.invite_active) {
    throw new HttpError(410, "This invite link is no longer active.", "INVITE_CLOSED");
  }

  const updated = await applyProfileUpdate(staff.id, body);
  if (!updated.full_name || !updated.profession_code) {
    throw new HttpError(
      400,
      "Full name and profession are required to join.",
      "PROFILE_INCOMPLETE",
    );
  }
  if (!roster.profession_codes.includes(updated.profession_code)) {
    throw new HttpError(
      400,
      "This roster is not open to your profession.",
      "PROFESSION_MISMATCH",
    );
  }

  const existing = await getAccess(staff.id, roster.id);

  if (existing?.status === "suspended") {
    throw new HttpError(
      403,
      "Your access to this roster is suspended. Contact a roster admin.",
      "ACCESS_SUSPENDED",
    );
  }

  let accessId = existing?.id ?? null;
  let status: "pending" | "active" = "pending";

  if (existing?.status === "active") {
    status = "active";
  } else if (existing) {
    await one(
      `update roster_access
       set status = 'pending', requested_at = now(), responded_at = null,
           updated_by = null
       where id = $1`,
      [existing.id],
    );
  } else {
    const created = await one<{ id: string }>(
      `insert into roster_access (roster_id, staff_id, status)
       values ($1, $2, 'pending')
       returning id`,
      [roster.id, staff.id],
    );
    accessId = created?.id ?? null;
  }

  if (status === "pending") {
    const admins = await many<{ staff_id: string; email: string | null }>(
      `select ra.staff_id, st.email
       from roster_access ra
       join staff st on st.id = ra.staff_id
       where ra.roster_id = $1 and ra.role_on_roster = 'roster_admin' and ra.status = 'active'`,
      [roster.id],
    );
    for (const admin of admins) {
      if (admin.staff_id === staff.id) continue;
      await notify(admin.staff_id, "join_request", {
        rosterId: roster.id,
        rosterName: roster.name,
        staffId: staff.id,
        staffName: updated.full_name,
      });
      await emailAccessRequested({
        to: admin.email,
        staffName: updated.full_name,
        rosterName: roster.name,
      });
    }
  }

  await audit({
    hospitalId: info.hospital.id,
    actorStaffId: staff.id,
    action: status === "active" ? "access.rejoin" : "access.request",
    entity: "roster_access",
    entityId: accessId,
    details: { rosterId: roster.id, rosterName: roster.name },
  });

  return json({
    status,
    roster: {
      id: roster.id,
      name: roster.name,
      slug: roster.slug,
    },
  });
}

const LIVE_STATUSES =
  "('booked','pending_reconfirmation','checked_in','completed','no_show')";

type DoctorInviteRow = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  profession_code: string | null;
  profession_other: string | null;
  nysc_status: "not_started" | "in_progress" | "completed";
  is_placeholder: boolean;
  invite_token: string | null;
  invite_roster_id: string | null;
  invite_accepted_at: string | null;
  invite_expires_at: string | null;
  merged_into_staff_id: string | null;
};

type DoctorInviteRosterRow = {
  id: string;
  hospital_id: string;
  name: string;
  slug: string;
  profession_codes: string[];
  archived_at: string | null;
  hospital_name: string;
  hospital_slug: string;
  timezone: string;
};

type DoctorShiftRow = {
  assignment_id: string;
  slot_id: string;
  status: string;
  slot_date: string;
  start_at: string | Date;
  end_at: string | Date;
  pay_ngn: number;
  unit_name: string;
};

function doctorShift(row: DoctorShiftRow) {
  return {
    assignmentId: row.assignment_id,
    slotId: row.slot_id,
    unitName: row.unit_name,
    slotDate: row.slot_date,
    startAt: new Date(row.start_at).toISOString(),
    endAt: new Date(row.end_at).toISOString(),
    status: row.status,
    payNgn: row.pay_ngn,
  };
}

async function loadDoctorInvite(token: string): Promise<{
  doctor: DoctorInviteRow;
  state: "open" | "accepted";
}> {
  const doctor = await one<DoctorInviteRow>(
    `select id, full_name, email, phone, profession_code, profession_other,
            nysc_status, is_placeholder, invite_token, invite_roster_id,
            invite_accepted_at, invite_expires_at, merged_into_staff_id
     from staff
     where invite_token = $1`,
    [token],
  );
  if (!doctor) {
    throw new HttpError(
      404,
      "This invite link is not valid.",
      "DOCTOR_INVITE_NOT_FOUND",
    );
  }

  const state = doctorInviteState({
    token: doctor.invite_token,
    acceptedAt: doctor.invite_accepted_at,
    expiresAt: doctor.invite_expires_at,
  });

  if (state === "accepted" || doctor.merged_into_staff_id) {
    return { doctor, state: "accepted" };
  }
  if (state === "expired") {
    throw new HttpError(
      410,
      "This invite link has expired. Ask your roster admin for a new one.",
      "DOCTOR_INVITE_EXPIRED",
    );
  }
  if (state === "missing" || !doctor.is_placeholder) {
    throw new HttpError(
      404,
      "This invite link is not valid.",
      "DOCTOR_INVITE_NOT_FOUND",
    );
  }

  return { doctor, state: "open" };
}

async function loadDoctorInviteRoster(
  doctor: DoctorInviteRow,
): Promise<DoctorInviteRosterRow> {
  let rosterId = doctor.invite_roster_id;
  if (!rosterId) {
    const fallback = await one<{ roster_id: string }>(
      `select s.roster_id
       from assignments a
       join slots s on s.id = a.slot_id
       where a.staff_id = $1
       order by s.start_at desc
       limit 1`,
      [doctor.id],
    );
    rosterId = fallback?.roster_id ?? null;
  }
  if (!rosterId) {
    throw new HttpError(
      400,
      "This invite is not linked to a roster.",
      "DOCTOR_INVITE_NO_ROSTER",
    );
  }

  const roster = await one<DoctorInviteRosterRow>(
    `select r.id, r.hospital_id, r.name, r.slug, r.profession_codes,
            r.archived_at, h.name as hospital_name, h.slug as hospital_slug,
            h.timezone
     from rosters r
     join hospitals h on h.id = r.hospital_id
     where r.id = $1`,
    [rosterId],
  );
  if (!roster || roster.archived_at || !isLaunchRoster(roster.slug)) {
    throw new HttpError(
      404,
      "This invite link is not valid.",
      "DOCTOR_INVITE_NOT_FOUND",
    );
  }
  return roster;
}

export async function getDoctorInvite(
  _req: Request,
  token: string,
): Promise<Response> {
  const { doctor, state } = await loadDoctorInvite(token);
  if (state === "accepted") {
    return json({ accepted: true, doctorName: doctor.full_name });
  }

  const roster = await loadDoctorInviteRoster(doctor);
  const shifts = await many<DoctorShiftRow>(
    `select a.id as assignment_id, a.slot_id, a.status,
            s.slot_date::text as slot_date, s.start_at, s.end_at,
            s.pay_ngn, u.name as unit_name
     from assignments a
     join slots s on s.id = a.slot_id
     join units u on u.id = s.unit_id
     where a.staff_id = $1
       and s.roster_id = $2
       and a.status in ${LIVE_STATUSES}
     order by s.start_at desc`,
    [doctor.id, roster.id],
  );

  return json({
    accepted: false,
    expiresAt: doctor.invite_expires_at,
    hospital: {
      name: roster.hospital_name,
      slug: roster.hospital_slug,
      timezone: roster.timezone,
    },
    roster: {
      id: roster.id,
      name: roster.name,
      slug: roster.slug,
      professionCodes: roster.profession_codes,
    },
    doctor: {
      fullName: doctor.full_name,
      email: doctor.email,
      phone: doctor.phone,
      professionCode: doctor.profession_code,
      professionOther: doctor.profession_other,
      nyscStatus: doctor.nysc_status,
    },
    shifts: shifts.map(doctorShift),
  });
}

export async function acceptDoctorInvite(
  req: Request,
  token: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const realStaff = await resolveStaff(user);
  if (await isAnyAdmin(realStaff.id)) {
    throw new HttpError(
      403,
      "Admin accounts cannot accept doctor invites. Sign out and use the doctor's own account.",
      "ADMIN_CANNOT_ACCEPT_INVITE",
    );
  }
  const body = parseBody(profileSchema, await readJson(req));

  if (!body.nysc_status) {
    throw new HttpError(400, "NYSC status is required.", "VALIDATION_ERROR");
  }
  const fullName = body.full_name?.trim();
  if (!fullName) {
    throw new HttpError(400, "Confirm your full name.", "VALIDATION_ERROR");
  }
  if (!body.profession_code) {
    throw new HttpError(400, "Choose your profession.", "VALIDATION_ERROR");
  }

  const { doctor, state } = await loadDoctorInvite(token);
  if (state === "accepted") {
    throw new HttpError(
      409,
      "This invite has already been used. Sign in to see your profile.",
      "DOCTOR_INVITE_USED",
    );
  }

  const roster = await loadDoctorInviteRoster(doctor);
  if (
    roster.profession_codes.length > 0 &&
    !roster.profession_codes.includes(body.profession_code)
  ) {
    throw new HttpError(
      400,
      "This roster is not open to your profession.",
      "PROFESSION_MISMATCH",
    );
  }

  // Validate and save the confirmed details on the real account before moving
  // the recorded shifts across.
  const updated = await applyProfileUpdate(realStaff.id, {
    ...body,
    full_name: fullName,
  });
  if (!updated.full_name || !updated.profession_code) {
    throw new HttpError(
      400,
      "Full name and profession are required to join.",
      "PROFILE_INCOMPLETE",
    );
  }

  let linked: number;
  try {
    linked = await tx(async (client) => {
      const moved = await client.query(
        `update assignments
         set staff_id = $1
         where staff_id = $2
         returning id`,
        [realStaff.id, doctor.id],
      );

      await client.query(
        `update payments set staff_id = $1 where staff_id = $2`,
        [realStaff.id, doctor.id],
      );

      const accessRows = await client.query(
        `select id, roster_id from roster_access where staff_id = $1`,
        [doctor.id],
      );
      for (const row of accessRows.rows) {
        const existing = await client.query(
          `select id from roster_access where roster_id = $1 and staff_id = $2`,
          [row.roster_id, realStaff.id],
        );
        if (existing.rows[0]) {
          await client.query(`delete from roster_access where id = $1`, [
            row.id,
          ]);
        } else {
          await client.query(
            `update roster_access set staff_id = $1 where id = $2`,
            [realStaff.id, row.id],
          );
        }
      }

      await client.query(
        `insert into roster_access
           (roster_id, staff_id, role_on_roster, status, responded_at)
         values ($1, $2, 'member', 'active', now())
         on conflict (roster_id, staff_id)
         do update set status = 'active', responded_at = now()`,
        [roster.id, realStaff.id],
      );

      await client.query(
        `update staff
         set invite_accepted_at = now(), merged_into_staff_id = $2,
             updated_at = now()
         where id = $1`,
        [doctor.id, realStaff.id],
      );

      return moved.rows.length;
    });
  } catch (err) {
    const pg = err as { code?: string };
    if (pg.code === "23P01") {
      throw new HttpError(
        409,
        "One of these shifts overlaps a shift already on your profile. Ask your roster admin to sort it out.",
        "LINK_OVERLAP",
      );
    }
    if (pg.code === "23505") {
      throw new HttpError(
        409,
        "One of these shifts is already on your profile. Ask your roster admin to sort it out.",
        "LINK_CONFLICT",
      );
    }
    throw err;
  }

  const admins = await many<{ staff_id: string }>(
    `select staff_id from roster_access
     where roster_id = $1 and role_on_roster = 'roster_admin' and status = 'active'`,
    [roster.id],
  );
  for (const admin of admins) {
    if (admin.staff_id === realStaff.id) continue;
    await notify(admin.staff_id, "doctor_joined", {
      rosterId: roster.id,
      rosterName: roster.name,
      staffId: realStaff.id,
      staffName: updated.full_name,
      linkedShifts: linked,
    });
  }

  await emailAccessGranted({
    to: updated.email,
    staffName: updated.full_name,
    rosterName: roster.name,
  });

  await audit({
    hospitalId: roster.hospital_id,
    actorStaffId: realStaff.id,
    action: "access.doctor_invite",
    entity: "staff",
    entityId: realStaff.id,
    details: {
      rosterId: roster.id,
      placeholderId: doctor.id,
      linkedShifts: linked,
    },
  });

  return json({
    status: "active",
    roster: {
      id: roster.id,
      name: roster.name,
      slug: roster.slug,
    },
    shiftsLinked: linked,
  });
}
