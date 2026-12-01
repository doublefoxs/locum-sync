import { z } from "zod";
import { many, one } from "../lib/db.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import {
  getRoster,
  isRosterAdmin,
  isSuperAdmin,
  requireActiveMember,
  requireRosterAdmin,
  resolveStaff,
  type NyscStatus,
  type Staff,
} from "../lib/permissions.js";
import { loadBoard } from "../lib/board.js";
import { profileCompleteness } from "../lib/profile.js";
import { audit } from "../lib/audit.js";
import { notify } from "../lib/notifications.js";
import { emailAccessGranted } from "../lib/email.js";
import { launchRosterSlugs } from "../lib/env.js";
import { monthBounds } from "../lib/time.js";

type RosterListRow = {
  id: string;
  name: string;
  slug: string;
  invite_slug: string;
  invite_active: boolean;
  hospital_id: string;
  hospital_name: string;
  hospital_slug: string;
  hospital_invite_slug: string;
  timezone: string;
  status: string | null;
  role_on_roster: string | null;
  pending_count: number;
  super_admin: boolean;
};

export async function listRosters(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);

  const rows = await many<RosterListRow>(
    `select r.id, r.name, r.slug, r.invite_slug, r.invite_active,
            h.id as hospital_id, h.name as hospital_name, h.slug as hospital_slug,
            h.invite_slug as hospital_invite_slug, h.timezone,
            ra.status, ra.role_on_roster,
            (
              select count(*)::int from roster_access p
              where p.roster_id = r.id and p.status = 'pending'
            ) as pending_count,
            exists(
              select 1 from hospital_roles hr
              where hr.hospital_id = r.hospital_id
                and hr.staff_id = $1 and hr.role = 'super_admin'
            ) as super_admin
     from rosters r
     join hospitals h on h.id = r.hospital_id
     left join roster_access ra on ra.roster_id = r.id and ra.staff_id = $1
     where r.archived_at is null
       and r.slug = any($2::text[])
       and (
         exists(
           select 1 from hospital_roles hr
           where hr.hospital_id = r.hospital_id
             and hr.staff_id = $1 and hr.role = 'super_admin'
         )
         or ra.status in ('pending','active','suspended')
       )
     order by h.name, r.name`,
    [staff.id, launchRosterSlugs()],
  );

  return json({
    rosters: rows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      inviteSlug: row.invite_slug,
      inviteActive: row.invite_active,
      hospitalId: row.hospital_id,
      hospitalName: row.hospital_name,
      hospitalSlug: row.hospital_slug,
      hospitalInviteSlug: row.hospital_invite_slug,
      timezone: row.timezone,
      status: row.status,
      roleOnRoster: row.role_on_roster,
      pendingCount: row.super_admin || row.role_on_roster === "roster_admin" ? row.pending_count : 0,
      canManage: row.super_admin || (row.role_on_roster === "roster_admin" && row.status === "active"),
      isSuperAdmin: row.super_admin,
    })),
  });
}

export async function getRosterBoard(
  req: Request,
  rosterId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const roster = await getRoster(rosterId);
  const url = new URL(req.url);
  const month = url.searchParams.get("month");
  let from = url.searchParams.get("from");
  let to = url.searchParams.get("to");

  if (month) {
    if (!/^\d{4}-\d{2}$/.test(month)) {
      throw new HttpError(400, "Month must be YYYY-MM.", "VALIDATION_ERROR");
    }
    const bounds = monthBounds(month);
    from = bounds.from;
    to = bounds.to;
  }

  if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    throw new HttpError(400, "from and to are required (YYYY-MM-DD).", "VALIDATION_ERROR");
  }
  if (from > to) {
    throw new HttpError(400, "The date range is invalid.", "VALIDATION_ERROR");
  }

  const superAdmin = await isSuperAdmin(staff.id, roster.hospital_id);
  const rosterAdmin = await isRosterAdmin(staff.id, rosterId);
  const admin = superAdmin || rosterAdmin;

  if (!admin) {
    await requireActiveMember(staff.id, rosterId);
  }

  const board = await loadBoard({
    staffId: staff.id,
    rosterId,
    from,
    to,
    admin,
    roster,
  });
  return json(board);
}

type AccessRow = {
  id: string;
  roster_id: string;
  staff_id: string;
  role_on_roster: "member" | "roster_admin";
  status: "pending" | "active" | "suspended" | "removed" | "declined";
  requested_at: string;
  responded_at: string | null;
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
  is_finance: boolean;
};

export async function listAccess(
  req: Request,
  rosterId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const { roster, superAdmin } = await requireRosterAdmin(staff.id, rosterId);

  const rows = await many<AccessRow>(
    `select ra.id, ra.roster_id, ra.staff_id, ra.role_on_roster, ra.status,
            ra.requested_at, ra.responded_at,
            st.full_name, st.email, st.phone, st.profession_code, st.profession_other,
            st.school, st.graduation_year, st.training_finished_year,
            st.training_place, st.nysc_status, st.nysc_year, st.nysc_place,
            st.currently_working, st.current_workplace,
            st.has_full_registration, st.license_number, st.license_valid_through
     from roster_access ra
     join rosters r on r.id = ra.roster_id
     join staff st on st.id = ra.staff_id
     where ra.roster_id = $1
       and ra.status in ('pending','active','suspended','removed','declined')
     order by
       case ra.status
         when 'pending' then 0
         when 'active' then 1
         when 'suspended' then 2
         when 'removed' then 3
         else 4
       end,
       st.full_name`,
    [rosterId],
  );

  return json({
    roster: {
      id: roster.id,
      name: roster.name,
      hospitalId: roster.hospital_id,
      hospitalName: roster.hospital_name,
    },
    canMakeAdmin: superAdmin,
    entries: rows.map((row) => {
      const profile = {
        ...row,
        auth_user_id: "",
        bank_name: null,
        account_number: null,
        account_name: null,
      } as Staff;
      const completeness = profileCompleteness(profile);
      return {
        id: row.id,
        staffId: row.staff_id,
        fullName: row.full_name,
        email: row.email,
        phone: row.phone,
        professionCode: row.profession_code,
        professionOther: row.profession_other,
        school: row.school,
        graduationYear: row.graduation_year,
        trainingFinishedYear: row.training_finished_year,
        trainingPlace: row.training_place,
        nyscStatus: row.nysc_status,
        nyscYear: row.nysc_year,
        nyscPlace: row.nysc_place,
        currentlyWorking: row.currently_working,
        currentWorkplace: row.current_workplace,
        hasFullRegistration: row.has_full_registration,
        licenseNumber: row.license_number,
        licenseValidThrough: row.license_valid_through,
        roleOnRoster: row.role_on_roster,
        status: row.status,
        requestedAt: row.requested_at,
        respondedAt: row.responded_at,
        completeness: {
          percent: completeness.percent,
          missing: completeness.missing,
        },
      };
    }),
  });
}

const accessActionSchema = z.object({
  action: z.enum([
    "approve",
    "decline",
    "suspend",
    "reactivate",
    "remove",
    "make_admin",
    "remove_admin",
  ]),
});

export async function updateAccess(
  req: Request,
  rosterId: string,
  targetStaffId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const actor = await resolveStaff(user);
  const { roster, superAdmin } = await requireRosterAdmin(actor.id, rosterId);
  const body = parseBody(accessActionSchema, await readJson(req));

  if (targetStaffId === actor.id) {
    throw new HttpError(400, "You cannot change your own access here.", "SELF_ACCESS");
  }
  if (
    (body.action === "make_admin" || body.action === "remove_admin") &&
    !superAdmin
  ) {
    throw new HttpError(403, "Only a super admin can change roster admins.", "FORBIDDEN");
  }

  const target = await one<{
    id: string;
    status: string;
    role_on_roster: string;
    full_name: string;
    email: string | null;
  }>(
    `select ra.id, ra.status, ra.role_on_roster, st.full_name, st.email
     from roster_access ra
     join staff st on st.id = ra.staff_id
     where ra.roster_id = $1 and ra.staff_id = $2`,
    [rosterId, targetStaffId],
  );
  if (!target) {
    throw new HttpError(404, "That person is not on this roster.", "NOT_FOUND");
  }

  const targetSuper = await isSuperAdmin(targetStaffId, roster.hospital_id);
  if (targetSuper && !superAdmin) {
    throw new HttpError(403, "Only a super admin can change a super admin.", "FORBIDDEN");
  }

  let status = target.status;
  let role = target.role_on_roster;

  switch (body.action) {
    case "approve":
      status = "active";
      break;
    case "decline":
      if (target.status !== "pending") {
        throw new HttpError(409, "Only pending requests can be declined.", "INVALID_STATE");
      }
      status = "declined";
      break;
    case "suspend":
      if (target.status !== "active") {
        throw new HttpError(409, "Only active members can be suspended.", "INVALID_STATE");
      }
      status = "suspended";
      break;
    case "reactivate":
      if (target.status !== "suspended") {
        throw new HttpError(409, "Only suspended members can be reactivated.", "INVALID_STATE");
      }
      status = "active";
      break;
    case "remove":
      status = "removed";
      break;
    case "make_admin":
      status = "active";
      role = "roster_admin";
      break;
    case "remove_admin":
      role = "member";
      break;
  }

  await one(
    `update roster_access
     set status = $3, role_on_roster = $4, responded_at = now(), updated_by = $5
     where id = $1 and roster_id = $2`,
    [target.id, rosterId, status, role, actor.id],
  );

  const notificationType =
    body.action === "approve"
      ? "access_approved"
      : body.action === "decline"
        ? "access_declined"
        : body.action === "suspend"
          ? "access_suspended"
          : body.action === "remove"
            ? "access_removed"
            : body.action === "make_admin"
              ? "roster_admin"
              : body.action === "remove_admin"
                ? "roster_admin_removed"
                : "access_reactivated";

  await notify(targetStaffId, notificationType, {
    rosterId,
    rosterName: roster.name,
    actorName: actor.full_name,
  });

  if (body.action === "approve" || body.action === "reactivate") {
    await emailAccessGranted({
      to: target.email,
      staffName: target.full_name,
      rosterName: roster.name,
    });
  }

  await audit({
    hospitalId: roster.hospital_id,
    actorStaffId: actor.id,
    action: `access.${body.action}`,
    entity: "roster_access",
    entityId: target.id,
    details: {
      rosterId,
      targetStaffId,
      targetName: target.full_name,
      status,
      role,
    },
  });

  return json({ ok: true, status, roleOnRoster: role });
}

export async function getInviteSettings(
  req: Request,
  rosterId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const { roster } = await requireRosterAdmin(staff.id, rosterId);
  return json({
    hospitalInviteSlug: roster.hospital_invite_slug,
    hospitalInviteActive: roster.hospital_invite_active,
    rosterInviteSlug: roster.invite_slug,
    rosterInviteActive: roster.invite_active,
    rosterSlug: roster.slug,
  });
}

const inviteToggleSchema = z.object({ active: z.boolean() });

export async function updateInvite(
  req: Request,
  rosterId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const { roster } = await requireRosterAdmin(staff.id, rosterId);
  const body = parseBody(inviteToggleSchema, await readJson(req));

  const updated = await one<{ invite_slug: string; invite_active: boolean }>(
    `update rosters set invite_active = $2 where id = $1
     returning invite_slug, invite_active`,
    [rosterId, body.active],
  );

  await audit({
    hospitalId: roster.hospital_id,
    actorStaffId: staff.id,
    action: "roster.invite.update",
    entity: "roster",
    entityId: rosterId,
    details: { active: body.active },
  });

  return json({
    rosterInviteSlug: updated?.invite_slug,
    rosterInviteActive: updated?.invite_active,
  });
}

export async function regenerateInvite(
  req: Request,
  rosterId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const { roster } = await requireRosterAdmin(staff.id, rosterId);

  let slug = "";
  for (let attempt = 0; attempt < 5; attempt += 1) {
    slug = crypto.randomUUID().replace(/-/g, "").slice(0, 10);
    const exists = await one<{ id: string }>(
      "select id from rosters where invite_slug = $1",
      [slug],
    );
    if (!exists) break;
    slug = "";
  }
  if (!slug) {
    throw new HttpError(500, "Could not create a new invite link.", "INVITE_SLUG");
  }

  await one("update rosters set invite_slug = $2 where id = $1", [
    rosterId,
    slug,
  ]);

  await audit({
    hospitalId: roster.hospital_id,
    actorStaffId: staff.id,
    action: "roster.invite.regenerate",
    entity: "roster",
    entityId: rosterId,
    details: { inviteSlug: slug },
  });

  return json({ rosterInviteSlug: slug });
}
