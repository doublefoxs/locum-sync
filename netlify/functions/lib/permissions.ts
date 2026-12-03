import { one } from "./db.js";
import type { AuthUser } from "./auth.js";
import {
  bootstrapSuperAdminEmail,
  isLaunchRoster,
  launchRosterSlugs,
} from "./env.js";
import { HttpError } from "./http.js";

export type NyscStatus = "not_started" | "in_progress" | "completed";

export type Staff = {
  id: string;
  auth_user_id: string | null;
  is_placeholder?: boolean;
  invite_token?: string | null;
  invite_roster_id?: string | null;
  invite_sent_at?: string | null;
  invite_accepted_at?: string | null;
  invite_expires_at?: string | null;
  merged_into_staff_id?: string | null;
  full_name: string;
  email: string | null;
  phone: string | null;
  profession_code: string | null;
  profession_other: string | null;
  school: string | null;
  graduation_year: number | null;
  training_finished_year: number | null;
  training_place: string | null;
  nysc_status: NyscStatus;
  nysc_year: number | null;
  nysc_place: string | null;
  currently_working: boolean | null;
  current_workplace: string | null;
  has_full_registration: boolean | null;
  license_number: string | null;
  license_valid_through: number | null;
  bank_name: string | null;
  account_number: string | null;
  account_name: string | null;
};

export type Roster = {
  id: string;
  hospital_id: string;
  name: string;
  slug: string;
  invite_slug: string;
  invite_active: boolean;
  profession_codes: string[];
  archived_at: string | null;
  hospital_name: string;
  hospital_slug: string;
  hospital_invite_slug: string;
  hospital_invite_active: boolean;
  timezone: string;
};

export type Access = {
  id: string;
  roster_id: string;
  staff_id: string;
  role_on_roster: "member" | "roster_admin";
  status: "pending" | "active" | "suspended" | "removed" | "declined";
};

export async function resolveStaff(user: AuthUser): Promise<Staff> {
  let staff = await one<Staff>(
    "select * from staff where auth_user_id = $1",
    [user.id],
  );

  if (!staff) {
    const fallbackName =
      user.name?.trim() ||
      user.email?.split("@")[0] ||
      "New staff member";
    staff = await one<Staff>(
      `insert into staff (auth_user_id, full_name, email)
       values ($1, $2, $3)
       returning *`,
      [user.id, fallbackName, user.email],
    );
  } else if (!staff.email && user.email) {
    staff = await one<Staff>(
      "update staff set email = $2, updated_at = now() where id = $1 returning *",
      [staff.id, user.email],
    );
  }

  if (!staff) {
    throw new HttpError(500, "Could not load your profile.", "PROFILE");
  }

  await ensureBootstrapSuperAdmin(staff, user);
  return staff;
}

async function ensureBootstrapSuperAdmin(
  staff: Staff,
  user: AuthUser,
): Promise<void> {
  const bootstrapEmail = bootstrapSuperAdminEmail();
  if (!bootstrapEmail) return;
  if ((staff.email ?? "").toLowerCase() !== bootstrapEmail) return;
  if ((user.email ?? "").toLowerCase() !== bootstrapEmail) return;

  const hospital = await one<{ id: string }>(
    "select id from hospitals where slug = 'onehealth'",
  );
  if (!hospital) return;

  await one(
    `insert into hospital_roles (hospital_id, staff_id, role)
     values ($1, $2, 'super_admin')
     on conflict do nothing`,
    [hospital.id, staff.id],
  );
}

export async function getRoster(rosterId: string): Promise<Roster> {
  const roster = await one<Roster>(
    `select r.*, h.name as hospital_name, h.slug as hospital_slug,
            h.invite_slug as hospital_invite_slug,
            h.invite_active as hospital_invite_active, h.timezone
     from rosters r
     join hospitals h on h.id = r.hospital_id
     where r.id = $1`,
    [rosterId],
  );
  if (!roster) throw new HttpError(404, "Roster not found.", "ROSTER_NOT_FOUND");
  if (!isLaunchRoster(roster.slug)) {
    throw new HttpError(404, "Roster not found.", "ROSTER_NOT_FOUND");
  }
  return roster;
}

export async function getAccess(
  staffId: string,
  rosterId: string,
): Promise<Access | null> {
  return one<Access>(
    "select * from roster_access where roster_id = $1 and staff_id = $2",
    [rosterId, staffId],
  );
}

export async function isSuperAdmin(
  staffId: string,
  hospitalId: string,
): Promise<boolean> {
  const row = await one<{ ok: boolean }>(
    `select exists(
       select 1 from hospital_roles
       where hospital_id = $1 and staff_id = $2 and role = 'super_admin'
     ) as ok`,
    [hospitalId, staffId],
  );
  return Boolean(row?.ok);
}

export type PaymentAccess = {
  hospitalIds: string[];
  rosterIds: string[];
  superAdmin: boolean;
};

export async function getSuperAdminHospitalIds(
  staffId: string,
): Promise<string[]> {
  const rows = await one<{ ids: string[] | null }>(
    `select coalesce(json_agg(hospital_id), '[]'::json) as ids
     from hospital_roles
     where staff_id = $1 and role = 'super_admin'`,
    [staffId],
  );
  return rows?.ids ?? [];
}

export async function getRosterAdminRosterIds(
  staffId: string,
): Promise<string[]> {
  const rows = await one<{ ids: string[] | null }>(
    `select coalesce(json_agg(ra.roster_id), '[]'::json) as ids
     from roster_access ra
     join rosters r on r.id = ra.roster_id
     where ra.staff_id = $1
       and ra.role_on_roster = 'roster_admin'
       and ra.status = 'active'
       and r.slug = any($2::text[])`,
    [staffId, launchRosterSlugs()],
  );
  return rows?.ids ?? [];
}

export async function requirePaymentAccess(
  staffId: string,
): Promise<PaymentAccess> {
  const [hospitalIds, rosterIds] = await Promise.all([
    getSuperAdminHospitalIds(staffId),
    getRosterAdminRosterIds(staffId),
  ]);
  if (hospitalIds.length === 0 && rosterIds.length === 0) {
    throw new HttpError(403, "Payment review access required.", "FORBIDDEN");
  }
  return {
    hospitalIds,
    rosterIds,
    superAdmin: hospitalIds.length > 0,
  };
}

export function canAccessPayment(
  access: PaymentAccess,
  hospitalId: string,
  rosterId: string,
): boolean {
  return (
    (access.superAdmin && access.hospitalIds.includes(hospitalId)) ||
    access.rosterIds.includes(rosterId)
  );
}

export async function isRosterAdmin(
  staffId: string,
  rosterId: string,
): Promise<boolean> {
  const row = await one<{ ok: boolean }>(
    `select exists(
       select 1 from roster_access
       where roster_id = $1 and staff_id = $2
         and role_on_roster = 'roster_admin' and status = 'active'
     ) as ok`,
    [rosterId, staffId],
  );
  return Boolean(row?.ok);
}

export async function requireRosterAdmin(
  staffId: string,
  rosterId: string,
): Promise<{ roster: Roster; superAdmin: boolean }> {
  const roster = await getRoster(rosterId);
  const superAdmin = await isSuperAdmin(staffId, roster.hospital_id);
  if (superAdmin) return { roster, superAdmin: true };
  if (await isRosterAdmin(staffId, rosterId)) {
    return { roster, superAdmin: false };
  }
  throw new HttpError(403, "Roster admin access required.", "FORBIDDEN");
}

export async function requireActiveMember(
  staffId: string,
  rosterId: string,
): Promise<Access> {
  const access = await getAccess(staffId, rosterId);
  if (!access || access.status !== "active" || access.role_on_roster !== "member") {
    throw new HttpError(
      403,
      "Only active roster members can do that.",
      "NOT_ACTIVE_MEMBER",
    );
  }
  return access;
}

export async function isAnyAdmin(staffId: string): Promise<boolean> {
  const row = await one<{ ok: boolean }>(
    `select (
       exists(select 1 from hospital_roles where staff_id = $1 and role = 'super_admin')
       or exists(
         select 1 from roster_access
         where staff_id = $1 and role_on_roster = 'roster_admin' and status = 'active'
       )
     ) as ok`,
    [staffId],
  );
  return Boolean(row?.ok);
}

export async function getHospitalRoles(
  staffId: string,
): Promise<{ hospital_id: string; role: string }[]> {
  const rows = await one<{ roles: { hospital_id: string; role: string }[] }>(
    `select coalesce(
       json_agg(json_build_object('hospital_id', hospital_id, 'role', role)),
       '[]'::json
     ) as roles
     from hospital_roles where staff_id = $1`,
    [staffId],
  );
  return rows?.roles ?? [];
}
