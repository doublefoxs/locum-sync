import { z } from "zod";
import { many, one } from "../lib/db.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import { getAccess, resolveStaff } from "../lib/permissions.js";
import { isLaunchRoster, launchRosterSlugs } from "../lib/env.js";
import { applyProfileUpdate, profileSchema } from "../lib/profile.js";
import { notify } from "../lib/notifications.js";
import { emailAccessRequested } from "../lib/email.js";
import { audit } from "../lib/audit.js";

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
