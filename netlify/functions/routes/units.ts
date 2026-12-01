import { z } from "zod";
import { many, one, tx } from "../lib/db.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import {
  getRoster,
  requireRosterAdmin,
  resolveStaff,
} from "../lib/permissions.js";
import { audit } from "../lib/audit.js";

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "Invalid id");

const unitSchema = z.object({
  name: z.string().trim().min(1).max(80),
  durationLabel: z.string().trim().min(1).max(40),
  defaultStart: z.string().regex(timePattern, "Start time must be HH:MM"),
  defaultDurationMinutes: z.number().int().min(1).max(2880),
  defaultPayNgn: z.number().int().min(0).max(100_000_000),
  position: z.number().int().min(0).max(999).optional(),
});

const unitPatchSchema = unitSchema.partial();

const reorderSchema = z.object({
  unitIds: z.array(uuid).min(1).max(200),
});

export async function createUnit(
  req: Request,
  rosterId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const { roster } = await requireRosterAdmin(staff.id, rosterId);
  const body = parseBody(unitSchema, await readJson(req));

  const created = await one<{ id: string; name: string }>(
    `insert into units
      (roster_id, name, duration_label, default_start,
       default_duration_minutes, default_pay_ngn, position)
     values ($1, $2, $3, $4::time, $5, $6, $7)
     returning id, name`,
    [
      rosterId,
      body.name,
      body.durationLabel,
      body.defaultStart,
      body.defaultDurationMinutes,
      body.defaultPayNgn,
      body.position ?? 0,
    ],
  );

  await audit({
    hospitalId: roster.hospital_id,
    actorStaffId: staff.id,
    action: "unit.create",
    entity: "unit",
    entityId: created?.id ?? null,
    details: { rosterId, ...body },
  });

  return json({ unit: created }, { status: 201 });
}

export async function reorderUnits(
  req: Request,
  rosterId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const { roster } = await requireRosterAdmin(staff.id, rosterId);
  const body = parseBody(reorderSchema, await readJson(req));

  // De-duplicate while keeping the requested order.
  const ordered = [...new Set(body.unitIds)];

  const active = await many<{ id: string }>(
    `select id from units where roster_id = $1 and archived_at is null`,
    [rosterId],
  );
  const activeIds = new Set(active.map((unit) => unit.id));

  if (
    ordered.length !== activeIds.size ||
    ordered.some((id) => !activeIds.has(id))
  ) {
    throw new HttpError(
      400,
      "Send every unit on this roster exactly once.",
      "UNIT_ORDER_MISMATCH",
    );
  }

  await tx(async (client) => {
    for (let index = 0; index < ordered.length; index += 1) {
      await client.query(
        `update units set position = $2 where id = $1 and roster_id = $3`,
        [ordered[index], index, rosterId],
      );
    }

    await audit(
      {
        hospitalId: roster.hospital_id,
        actorStaffId: staff.id,
        action: "unit.reorder",
        entity: "roster",
        entityId: rosterId,
        details: { unitIds: ordered },
      },
      client,
    );
  });

  return json({ ok: true, unitIds: ordered });
}

async function loadUnit(unitId: string) {
  const unit = await one<{
    id: string;
    roster_id: string;
    name: string;
    duration_label: string;
    default_start: string;
    default_duration_minutes: number;
    default_pay_ngn: number;
    position: number;
    archived_at: string | null;
  }>(
    `select id, roster_id, name, duration_label, default_start,
            default_duration_minutes, default_pay_ngn, position, archived_at
     from units where id = $1`,
    [unitId],
  );
  if (!unit) throw new HttpError(404, "Unit not found.", "UNIT_NOT_FOUND");
  return unit;
}

export async function updateUnit(
  req: Request,
  unitId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const unit = await loadUnit(unitId);
  const { roster } = await requireRosterAdmin(staff.id, unit.roster_id);
  const body = parseBody(unitPatchSchema, await readJson(req));

  if (unit.archived_at) {
    throw new HttpError(409, "This unit has been removed.", "UNIT_ARCHIVED");
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  const add = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  if (body.name !== undefined) add("name", body.name);
  if (body.durationLabel !== undefined) add("duration_label", body.durationLabel);
  if (body.defaultStart !== undefined) add("default_start", body.defaultStart);
  if (body.defaultDurationMinutes !== undefined) {
    add("default_duration_minutes", body.defaultDurationMinutes);
  }
  if (body.defaultPayNgn !== undefined) add("default_pay_ngn", body.defaultPayNgn);
  if (body.position !== undefined) add("position", body.position);

  if (sets.length === 0) {
    return json({ unit });
  }

  params.push(unitId);
  const updated = await one(
    `update units set ${sets.join(", ")} where id = $${params.length}
     returning id, roster_id, name, duration_label, default_start,
               default_duration_minutes, default_pay_ngn, position`,
    params,
  );

  await audit({
    hospitalId: roster.hospital_id,
    actorStaffId: staff.id,
    action: "unit.update",
    entity: "unit",
    entityId: unitId,
    details: body,
  });

  return json({ unit: updated });
}

export async function deleteUnit(
  req: Request,
  unitId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const unit = await loadUnit(unitId);
  const { roster } = await requireRosterAdmin(staff.id, unit.roster_id);

  if (unit.archived_at) {
    return json({ archived: true, openCancelled: 0, claimedKept: 0 });
  }

  const result = await tx(async (client) => {
    const counts = await client.query(
      `select
         count(*) filter (
           where s.cancelled_at is null and coalesce(sf.taken, 0) = 0
         )::int as open,
         count(*) filter (
           where s.cancelled_at is null and coalesce(sf.taken, 0) > 0
         )::int as claimed
       from slots s
       left join slot_fill sf on sf.slot_id = s.id
       where s.unit_id = $1`,
      [unitId],
    );

    await client.query("update units set archived_at = now() where id = $1", [
      unitId,
    ]);

    await client.query(
      `update slots s
       set cancelled_at = now(), updated_at = now()
       where s.unit_id = $1
         and s.cancelled_at is null
         and not exists (
           select 1 from assignments a
           where a.slot_id = s.id
             and a.status in ('booked','pending_reconfirmation','checked_in','completed','no_show')
         )`,
      [unitId],
    );

    const row = counts.rows[0] ?? {};
    return {
      openCancelled: Number(row.open ?? 0),
      claimedKept: Number(row.claimed ?? 0),
    };
  });

  await audit({
    hospitalId: roster.hospital_id,
    actorStaffId: staff.id,
    action: "unit.archive",
    entity: "unit",
    entityId: unitId,
    details: { ...result, rosterId: unit.roster_id },
  });

  return json({ archived: true, ...result });
}

export async function requireRosterForUnit(unitId: string) {
  const unit = await loadUnit(unitId);
  return getRoster(unit.roster_id);
}
