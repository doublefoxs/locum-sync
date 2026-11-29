import { many } from "../lib/db.js";
import { requireAuth } from "../lib/auth.js";
import { json, parseBody, readJson } from "../lib/http.js";
import {
  getHospitalRoles,
  isAnyAdmin,
  resolveStaff,
  type Staff,
} from "../lib/permissions.js";
import { launchRosterSlugs } from "../lib/env.js";
import { unreadNotificationCount } from "../lib/notifications.js";
import {
  applyProfileUpdate,
  profileCompleteness,
  profileSchema,
} from "../lib/profile.js";

type AccessRow = {
  roster_id: string;
  role_on_roster: "member" | "roster_admin";
  status: "pending" | "active" | "suspended" | "removed" | "declined";
  requested_at: string;
  responded_at: string | null;
  roster_name: string;
  roster_slug: string;
  roster_invite_slug: string;
  roster_invite_active: boolean;
  profession_codes: string[];
  hospital_id: string;
  hospital_name: string;
  hospital_slug: string;
  hospital_invite_slug: string;
  timezone: string;
};

type ShiftRow = {
  id: string;
  slot_id: string;
  status: string;
  claimed_at: string;
  slot_version_confirmed: number | null;
  reconfirm_requested_at: string | null;
  reconfirmed_at: string | null;
  start_at: string;
  end_at: string;
  pay_ngn: number;
  slot_date: string;
  version: number;
  unit_name: string;
  roster_name: string;
  roster_slug: string;
  hospital_name: string;
  timezone: string;
  grace_minutes: number;
  slot_visibility: "broadcast" | "targeted";
  attendance_id: string | null;
  sign_in_at: string | null;
  sign_out_at: string | null;
  sign_in_late: boolean | null;
  attendance_flagged: boolean;
  payment_status: string | null;
};

function toIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function loadMe(staff: Staff) {
  const [roles, rosters, unread, admin] = await Promise.all([
    getHospitalRoles(staff.id),
    many<AccessRow>(
      `select ra.roster_id, ra.role_on_roster, ra.status,
              ra.requested_at, ra.responded_at,
              r.name as roster_name, r.slug as roster_slug,
              r.invite_slug as roster_invite_slug,
              r.invite_active as roster_invite_active,
              r.profession_codes,
              h.id as hospital_id, h.name as hospital_name,
              h.slug as hospital_slug, h.invite_slug as hospital_invite_slug,
              h.timezone
       from roster_access ra
       join rosters r on r.id = ra.roster_id
       join hospitals h on h.id = r.hospital_id
       where ra.staff_id = $1
         and r.archived_at is null
         and r.slug = any($2::text[])
       order by ra.status = 'pending' desc, h.name, r.name`,
      [staff.id, launchRosterSlugs()],
    ),
    unreadNotificationCount(staff.id),
    isAnyAdmin(staff.id),
  ]);

  const completeness = profileCompleteness(staff);
  const isSuperAdmin = roles.some((role) => role.role === "super_admin");
  const isRosterAdmin = rosters.some(
    (row) => row.role_on_roster === "roster_admin" && row.status === "active",
  );

  return {
    staff: {
      id: staff.id,
      fullName: staff.full_name,
      email: staff.email,
      phone: staff.phone,
      professionCode: staff.profession_code,
      professionOther: staff.profession_other,
      school: staff.school,
      graduationYear: staff.graduation_year,
      trainingFinishedYear: staff.training_finished_year,
      trainingPlace: staff.training_place,
      nyscStatus: staff.nysc_status,
      nyscYear: staff.nysc_year,
      nyscPlace: staff.nysc_place,
      currentlyWorking: staff.currently_working,
      currentWorkplace: staff.current_workplace,
      hasFullRegistration: staff.has_full_registration,
      licenseNumber: staff.license_number,
      licenseValidThrough: staff.license_valid_through,
      bankName: staff.bank_name,
      accountNumber: staff.account_number,
      accountName: staff.account_name,
    },
    completeness,
    roles,
    rosters: rosters.map((row) => ({
      id: row.roster_id,
      name: row.roster_name,
      slug: row.roster_slug,
      inviteSlug: row.roster_invite_slug,
      inviteActive: row.roster_invite_active,
      professionCodes: row.profession_codes,
      hospitalId: row.hospital_id,
      hospitalName: row.hospital_name,
      hospitalSlug: row.hospital_slug,
      hospitalInviteSlug: row.hospital_invite_slug,
      timezone: row.timezone,
      roleOnRoster: row.role_on_roster,
      status: row.status,
      requestedAt: row.requested_at,
      respondedAt: row.responded_at,
    })),
    unreadNotifications: unread,
    isSuperAdmin,
    isRosterAdmin,
    isAdmin: admin,
  };
}

export async function getMe(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  return json(await loadMe(staff));
}

export async function updateProfile(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(profileSchema, await readJson(req));
  const updated = await applyProfileUpdate(staff.id, body);
  return json(await loadMe(updated));
}

export async function getMyShifts(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);

  const shifts = await many<ShiftRow>(
    `select a.id, a.slot_id, a.status, a.claimed_at,
            a.slot_version_confirmed, a.reconfirm_requested_at, a.reconfirmed_at,
            s.start_at, s.end_at, s.pay_ngn, s.slot_date::text as slot_date, s.version,
             s.visibility as slot_visibility,
             at.id as attendance_id, at.sign_in_at, at.sign_out_at,
             at.sign_in_late, coalesce(at.flagged, false) as attendance_flagged,
             p.status as payment_status,
             u.name as unit_name,

            r.name as roster_name, r.slug as roster_slug,
             h.name as hospital_name, h.timezone, h.grace_minutes

     from assignments a
     join slots s on s.id = a.slot_id
     join units u on u.id = s.unit_id
     join rosters r on r.id = s.roster_id
      join hospitals h on h.id = r.hospital_id
       left join attendance at on at.assignment_id = a.id
       left join payments p on p.assignment_id = a.id
       where a.staff_id = $1


       and a.status in ('booked','pending_reconfirmation','checked_in','completed','no_show')
     order by s.start_at desc
     limit 250`,
    [staff.id],
  );

  const totalPayNgn = shifts
    .filter((shift) =>
      ["booked", "pending_reconfirmation", "checked_in", "completed"].includes(
        shift.status,
      ),
    )
    .reduce((sum, shift) => sum + shift.pay_ngn, 0);

  const cancellationState = (shift: ShiftRow) => {
    const cancellableStatus = ["booked", "pending_reconfirmation"].includes(
      shift.status,
    );
    const withinCancelWindow =
      new Date(shift.start_at).getTime() - Date.now() <= 24 * 60 * 60 * 1000;
    return {
      canCancel: cancellableStatus && !withinCancelWindow,
      cancelBlockedReason:
        cancellableStatus && withinCancelWindow
          ? "Cancellation closes 24 hours before the shift."
          : null,
    };
  };

  return json({
    totalPayNgn,
    shifts: shifts.map((shift) => ({
      id: shift.id,
      slotId: shift.slot_id,
      status: shift.status,
      claimedAt: shift.claimed_at,
      slotVersionConfirmed: shift.slot_version_confirmed,
      reconfirmRequestedAt: shift.reconfirm_requested_at,
      reconfirmedAt: shift.reconfirmed_at,
      startAt: new Date(shift.start_at).toISOString(),
      endAt: new Date(shift.end_at).toISOString(),
      payNgn: shift.pay_ngn,
      slotDate: shift.slot_date,
      slotVersion: shift.version,
      visibility: shift.slot_visibility,
      attendance: shift.attendance_id
        ? {
            signInAt: toIso(shift.sign_in_at),
            signOutAt: toIso(shift.sign_out_at),
            signInLate: shift.sign_in_late,
            flagged: Boolean(shift.attendance_flagged),
          }
        : null,
      unitName: shift.unit_name,
      rosterName: shift.roster_name,
      rosterSlug: shift.roster_slug,
      hospitalName: shift.hospital_name,
      timezone: shift.timezone,
      graceMinutes: shift.grace_minutes,
      paymentStatus: shift.payment_status,
      canReconfirm: shift.status === "pending_reconfirmation",
      ...cancellationState(shift),
    })),
  });
}
