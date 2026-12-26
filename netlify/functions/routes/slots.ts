import { z } from "zod";
import { many, one, tx, type DbClient } from "../lib/db.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import {
  requireRosterAdmin,
  resolveStaff,
  type Staff,
} from "../lib/permissions.js";
import { isLaunchRoster } from "../lib/env.js";
import { audit } from "../lib/audit.js";
import { notify } from "../lib/notifications.js";
import { emailShiftCancelled } from "../lib/email.js";
import { zonedStart, endAt, displayDateTime } from "../lib/time.js";

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "Invalid id");
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

const slotSchema = z.object({
  unitId: uuid,
  slotDate: z.string().regex(datePattern, "Date must be YYYY-MM-DD"),
  startTime: z.string().regex(timePattern, "Start time must be HH:MM"),
  durationMinutes: z.number().int().min(1).max(2880),
  payNgn: z.number().int().min(0).max(100_000_000),
  capacity: z.number().int().min(1).max(50),
  // Omit audience to save as a draft. Provide "all" or "selected" to publish
  // immediately when the shift is created.
  audience: z.enum(["all", "selected"]).optional(),
  targetStaffIds: z.array(uuid).max(200).optional(),
});

const slotPatchSchema = z.object({
  startTime: z.string().regex(timePattern, "Start time must be HH:MM").optional(),
  durationMinutes: z.number().int().min(1).max(2880).optional(),
  payNgn: z.number().int().min(0).max(100_000_000).optional(),
  capacity: z.number().int().min(1).max(50).optional(),
  visibility: z.enum(["broadcast", "targeted"]).optional(),
  targetStaffIds: z.array(uuid).max(200).optional(),
});

const publishSchema = z.object({
  slotIds: z.array(uuid).min(1).max(100),
  audience: z.enum(["all", "selected"]),
  targetStaffIds: z.array(uuid).max(200).optional(),
});

const bulkSchema = z.object({
  rosterId: uuid,
  unitId: uuid,
  dates: z.array(z.string().regex(datePattern)).min(1).max(62),
  payNgn: z.number().int().min(0).max(100_000_000).optional(),
  capacity: z.number().int().min(1).max(50).optional(),
  audience: z.enum(["all", "selected"]).optional(),
  targetStaffIds: z.array(uuid).max(200).optional(),
});

const seatsSchema = z.object({ delta: z.union([z.literal(1), z.literal(-1)]) });

type UnitForSlot = {
  id: string;
  roster_id: string;
  name: string;
  default_start: string;
  default_duration_minutes: number;
  default_pay_ngn: number;
  archived_at: string | null;
  roster_slug: string;
  roster_name: string;
  hospital_id: string;
  hospital_name: string;
  timezone: string;
};

async function loadUnitForSlot(unitId: string): Promise<UnitForSlot> {
  const unit = await one<UnitForSlot>(
    `select u.id, u.roster_id, u.name, u.default_start,
            u.default_duration_minutes, u.default_pay_ngn, u.archived_at,
            r.slug as roster_slug, r.name as roster_name,
            h.id as hospital_id, h.name as hospital_name, h.timezone
     from units u
     join rosters r on r.id = u.roster_id
     join hospitals h on h.id = r.hospital_id
     where u.id = $1`,
    [unitId],
  );
  if (!unit) throw new HttpError(404, "Unit not found.", "UNIT_NOT_FOUND");
  if (unit.archived_at) {
    throw new HttpError(409, "This unit has been removed.", "UNIT_ARCHIVED");
  }
  if (!isLaunchRoster(unit.roster_slug)) {
    throw new HttpError(404, "Unit not found.", "UNIT_NOT_FOUND");
  }
  return unit;
}

/** Every id must be an active doctor (roster member) on this roster. */
async function assertActiveTargets(
  rosterId: string,
  staffIds: string[],
): Promise<string[]> {
  const unique = [...new Set(staffIds)];
  if (unique.length === 0) {
    throw new HttpError(400, "Choose at least one doctor.", "TARGET_REQUIRED");
  }
  const rows = await many<{ staff_id: string }>(
    `select staff_id from roster_access
      where roster_id = $1 and staff_id = any($2::uuid[])
        and status = 'active' and role_on_roster = 'member'`,
    [rosterId, unique],
  );
  if (rows.length !== unique.length) {
    throw new HttpError(
      400,
      "Early access can only be given to active doctors on this roster.",
      "TARGET_NOT_MEMBER",
    );
  }
  return unique;
}

async function setTargets(
  client: DbClient | null,
  slotId: string,
  staffIds: string[],
) {
  const run = async (sql: string, params: unknown[]) => {
    if (client) await client.query(sql, params);
    else await one(sql, params);
  };
  await run("delete from slot_targets where slot_id = $1", [slotId]);
  for (const staffId of staffIds) {
    await run(
      "insert into slot_targets (slot_id, staff_id) values ($1, $2)",
      [slotId, staffId],
    );
  }
}

async function activeMemberIds(
  client: DbClient,
  rosterId: string,
): Promise<string[]> {
  const rows = await client.query(
    `select staff_id from roster_access
      where roster_id = $1 and status = 'active' and role_on_roster = 'member'`,
    [rosterId],
  );
  return (rows.rows as { staff_id: string }[]).map((row) =>
    String(row.staff_id),
  );
}

export async function createSlot(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(slotSchema, await readJson(req));
  const unit = await loadUnitForSlot(body.unitId);
  await requireRosterAdmin(staff.id, unit.roster_id);

  const start = zonedStart(body.slotDate, body.startTime, unit.timezone);
  const end = endAt(start, body.durationMinutes);

  // No audience means save as a draft. "all" publishes straight away to every
  // active doctor on the roster; "selected" gives the chosen doctors early
  // access first.
  const isDraft = body.audience === undefined;
  const audience = body.audience;
  const visibility = audience === "selected" ? "targeted" : "broadcast";
  const targetIds =
    audience === "selected"
      ? await assertActiveTargets(unit.roster_id, body.targetStaffIds ?? [])
      : [];

  const outcome = await tx(async (client) => {
    let created: { id: string } | null;
    try {
      const inserted = await client.query(
        `insert into slots
          (roster_id, unit_id, slot_date, start_at, end_at, pay_ngn,
           capacity, visibility, is_draft, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         returning id`,
        [
          unit.roster_id,
          unit.id,
          body.slotDate,
          start.toISOString(),
          end.toISOString(),
          body.payNgn,
          body.capacity,
          visibility,
          isDraft,
          staff.id,
        ],
      );
      created = (inserted.rows[0] as { id: string } | undefined) ?? null;
    } catch (err) {
      throw mapSlotError(err, "That unit already has a shift at this time.");
    }
    if (!created) throw new HttpError(500, "Could not create the shift.", "SLOT_CREATE");

    let notified = 0;
    if (audience) {
      const recipients =
        audience === "selected"
          ? targetIds
          : await activeMemberIds(client, unit.roster_id);
      if (audience === "selected") {
        await setTargets(client, created.id, targetIds);
      }
      for (const recipientId of recipients) {
        await notify(
          recipientId,
          audience === "selected" ? "early_access" : "new_shifts",
          {
            slotId: created.id,
            unitName: unit.name,
            rosterName: unit.roster_name,
            startAt: start.toISOString(),
            payNgn: body.payNgn,
          },
          client,
        );
        notified += 1;
      }
    }

    await audit(
      {
        hospitalId: unit.hospital_id,
        actorStaffId: staff.id,
        action: "slot.create",
        entity: "slot",
        entityId: created.id,
        details: {
          ...body,
          targetStaffIds: audience === "selected" ? targetIds : [],
          rosterId: unit.roster_id,
          draft: isDraft,
        },
      },
      client,
    );

    if (audience) {
      await audit(
        {
          hospitalId: unit.hospital_id,
          actorStaffId: staff.id,
          action: "slot.publish",
          entity: "slot",
          entityId: created.id,
          details: {
            rosterId: unit.roster_id,
            unitName: unit.name,
            slotDate: body.slotDate,
            startAt: start.toISOString(),
            audience,
            targetStaffIds: audience === "selected" ? targetIds : [],
            draft: false,
            direct: true,
          },
        },
        client,
      );
    }

    return { slot: created, notified };
  });

  return json(outcome, { status: 201 });
}

export async function bulkCreateSlots(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(bulkSchema, await readJson(req));
  const unit = await loadUnitForSlot(body.unitId);
  if (unit.roster_id !== body.rosterId) {
    throw new HttpError(400, "That unit is not on this roster.", "UNIT_ROSTER");
  }
  await requireRosterAdmin(staff.id, unit.roster_id);

  const payNgn = body.payNgn ?? unit.default_pay_ngn;
  const capacity = body.capacity ?? 1;
  const audience = body.audience;
  const isDraft = audience === undefined;
  const visibility = audience === "selected" ? "targeted" : "broadcast";
  const targetIds =
    audience === "selected"
      ? await assertActiveTargets(unit.roster_id, body.targetStaffIds ?? [])
      : [];

  const outcome = await tx(async (client) => {
    const rows: { id: string; slot_date: string; start_at: string }[] = [];
    for (const date of body.dates) {
      const start = zonedStart(
        date,
        String(unit.default_start).slice(0, 5),
        unit.timezone,
      );
      const end = endAt(start, unit.default_duration_minutes);
      const inserted = await client.query(
        `insert into slots
          (roster_id, unit_id, slot_date, start_at, end_at, pay_ngn,
           capacity, visibility, is_draft, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         on conflict (unit_id, slot_date, start_at) do nothing
         returning id, slot_date::text as slot_date, start_at`,
        [
          unit.roster_id,
          unit.id,
          date,
          start.toISOString(),
          end.toISOString(),
          payNgn,
          capacity,
          visibility,
          isDraft,
          staff.id,
        ],
      );
      rows.push(
        ...(inserted.rows as {
          id: string;
          slot_date: string;
          start_at: string;
        }[]),
      );
    }

    let notified = 0;
    if (audience) {
      const recipients =
        audience === "selected"
          ? targetIds
          : await activeMemberIds(client, unit.roster_id);
      for (const row of rows) {
        if (audience === "selected") {
          await setTargets(client, row.id, targetIds);
        }
        const startAt = new Date(row.start_at).toISOString();
        for (const recipientId of recipients) {
          await notify(
            recipientId,
            audience === "selected" ? "early_access" : "new_shifts",
            {
              slotId: row.id,
              unitName: unit.name,
              rosterName: unit.roster_name,
              startAt,
              payNgn,
            },
            client,
          );
          notified += 1;
        }
        await audit(
          {
            hospitalId: unit.hospital_id,
            actorStaffId: staff.id,
            action: "slot.publish",
            entity: "slot",
            entityId: row.id,
            details: {
              rosterId: unit.roster_id,
              unitName: unit.name,
              slotDate: row.slot_date,
              startAt,
              audience,
              targetStaffIds: audience === "selected" ? targetIds : [],
              draft: false,
              direct: true,
            },
          },
          client,
        );
      }
    }

    await audit(
      {
        hospitalId: unit.hospital_id,
        actorStaffId: staff.id,
        action: "slot.bulk_create",
        entity: "slot",
        details: {
          rosterId: unit.roster_id,
          unitId: unit.id,
          dates: body.dates,
          payNgn,
          capacity,
          created: rows.length,
          draft: isDraft,
          audience: audience ?? null,
          targetStaffIds: audience === "selected" ? targetIds : [],
          notified,
        },
      },
      client,
    );

    return { created: rows.length, notified };
  });

  return json(outcome);
}

type SlotRow = {
  id: string;
  roster_id: string;
  unit_id: string;
  slot_date: string;
  start_at: string;
  end_at: string;
  pay_ngn: number;
  capacity: number;
  visibility: "broadcast" | "targeted";
  is_draft: boolean;
  version: number;
  cancelled_at: string | null;
  roster_slug: string;
  roster_name: string;
  unit_name: string;
  hospital_id: string;
  hospital_name: string;
  timezone: string;
};

export async function loadSlot(slotId: string): Promise<SlotRow> {
  const slot = await one<SlotRow>(
    `select s.id, s.roster_id, s.unit_id, s.slot_date::text as slot_date,
            s.start_at, s.end_at, s.pay_ngn, s.capacity, s.visibility, s.is_draft,
            s.version, s.cancelled_at,
            r.slug as roster_slug, r.name as roster_name,
            u.name as unit_name,
            h.id as hospital_id, h.name as hospital_name, h.timezone
     from slots s
     join rosters r on r.id = s.roster_id
     join units u on u.id = s.unit_id
     join hospitals h on h.id = r.hospital_id
     where s.id = $1`,
    [slotId],
  );
  if (!slot) throw new HttpError(404, "Shift not found.", "SLOT_NOT_FOUND");
  if (!isLaunchRoster(slot.roster_slug)) {
    throw new HttpError(404, "Shift not found.", "SLOT_NOT_FOUND");
  }
  return slot;
}

export async function updateSlot(
  req: Request,
  slotId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const slot = await loadSlot(slotId);
  const { roster } = await requireRosterAdmin(staff.id, slot.roster_id);
  const body = parseBody(slotPatchSchema, await readJson(req));

  if (slot.cancelled_at) {
    throw new HttpError(409, "This shift has been cancelled.", "SLOT_CANCELLED");
  }

  const fill = await one<{ taken: number }>(
    "select taken from slot_fill where slot_id = $1",
    [slotId],
  );
  const taken = Number(fill?.taken ?? 0);

  const oldStart = new Date(slot.start_at);
  const oldEnd = new Date(slot.end_at);
  const oldDuration = Math.round((oldEnd.getTime() - oldStart.getTime()) / 60000);

  const newStart =
    body.startTime !== undefined
      ? zonedStart(slot.slot_date, body.startTime, slot.timezone)
      : oldStart;
  const newDuration = body.durationMinutes ?? oldDuration;
  const newEnd = endAt(newStart, newDuration);

  const timeChanged = newStart.getTime() !== oldStart.getTime();
  const durationChanged = newDuration !== oldDuration;
  const payChanged = body.payNgn !== undefined && body.payNgn !== slot.pay_ngn;
  const needsReconfirm = (timeChanged || durationChanged || payChanged) && taken > 0;

  if (body.capacity !== undefined && body.capacity < taken) {
    throw new HttpError(
      409,
      `This shift already has ${taken} people. Increase seats instead of reducing below that.`,
      "CAPACITY_BELOW_TAKEN",
    );
  }

  let nextVisibility = body.visibility;
  if (body.targetStaffIds !== undefined) {
    nextVisibility = body.targetStaffIds.length > 0 ? "targeted" : "broadcast";
  }
  let nextTargetIds: string[] | undefined;
  if (nextVisibility === "targeted") {
    if (body.targetStaffIds !== undefined) {
      nextTargetIds = await assertActiveTargets(
        slot.roster_id,
        body.targetStaffIds,
      );
    } else {
      const existing = await many<{ staff_id: string }>(
        "select staff_id from slot_targets where slot_id = $1 order by staff_id",
        [slotId],
      );
      if (existing.length === 0) {
        throw new HttpError(400, "Choose at least one doctor.", "TARGET_REQUIRED");
      }
      nextTargetIds = existing.map((row) => row.staff_id);
    }
  } else if (nextVisibility === "broadcast") {
    nextTargetIds = [];
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  const add = (column: string, value: unknown) => {
    params.push(value);
    sets.push(`${column} = $${params.length}`);
  };

  if (timeChanged || durationChanged) {
    add("start_at", newStart.toISOString());
    add("end_at", newEnd.toISOString());
  }
  if (body.payNgn !== undefined) add("pay_ngn", body.payNgn);
  if (body.capacity !== undefined) add("capacity", body.capacity);
  if (nextVisibility !== undefined) add("visibility", nextVisibility);
  if (needsReconfirm) add("version", slot.version + 1);
  add("updated_at", new Date().toISOString());

  params.push(slotId);

  try {
    await tx(async (client) => {
      await client.query(
        `update slots set ${sets.join(", ")} where id = $${params.length}`,
        params,
      );

      if (nextTargetIds !== undefined) {
        await setTargets(client, slotId, nextTargetIds);
      }

      if (needsReconfirm) {
        const assignments = await client.query(
          `update assignments
           set status = 'pending_reconfirmation',
               reconfirm_requested_at = now()
           where slot_id = $1
             and status in ('booked','pending_reconfirmation')
           returning staff_id`,
          [slotId],
        );
        for (const row of assignments.rows) {
          await notify(
            String(row.staff_id),
            "reconfirm_needed",
            {
              slotId,
              unitName: slot.unit_name,
              rosterName: slot.roster_name,
              startAt: newStart.toISOString(),
              payNgn: body.payNgn ?? slot.pay_ngn,
            },
            client,
          );
        }
      }

      await audit(
        {
          hospitalId: roster.hospital_id,
          actorStaffId: staff.id,
          action: "slot.update",
          entity: "slot",
          entityId: slotId,
          details: {
            ...body,
            version: needsReconfirm ? slot.version + 1 : slot.version,
            reconfirm: needsReconfirm,
          },
        },
        client,
      );
    });
  } catch (err) {
    throw mapSlotError(err, "That unit already has a shift at this time.");
  }

  return json({
    ok: true,
    version: needsReconfirm ? slot.version + 1 : slot.version,
    reconfirm: needsReconfirm,
  });
}

export async function deleteSlot(
  req: Request,
  slotId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const slot = await loadSlot(slotId);
  const { roster } = await requireRosterAdmin(staff.id, slot.roster_id);

  if (slot.cancelled_at) {
    throw new HttpError(404, "Shift not found.", "SLOT_NOT_FOUND");
  }

  const result = await tx(async (client) => {
    const claimed = await client.query(
      `select 1 from assignments
        where slot_id = $1
          and status in ('booked','pending_reconfirmation','checked_in','completed','no_show')
        limit 1`,
      [slotId],
    );
    if (claimed.rows.length > 0) {
      throw new HttpError(
        409,
        "This shift has claims. Release them before removing it.",
        "SLOT_HAS_CLAIMS",
      );
    }

    const deleted = await client.query(
      "delete from slots where id = $1 returning id",
      [slotId],
    );
    if (deleted.rows.length === 0) {
      throw new HttpError(404, "Shift not found.", "SLOT_NOT_FOUND");
    }

    await audit(
      {
        hospitalId: roster.hospital_id,
        actorStaffId: staff.id,
        action: "slot.delete",
        entity: "slot",
        entityId: slotId,
        details: {
          rosterId: slot.roster_id,
          unitName: slot.unit_name,
          slotDate: slot.slot_date,
          startAt: slot.start_at,
        },
      },
      client,
    );

    return { deleted: true };
  });

  return json(result);
}

export async function updateSeats(
  req: Request,
  slotId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const slot = await loadSlot(slotId);
  await requireRosterAdmin(staff.id, slot.roster_id);
  const body = parseBody(seatsSchema, await readJson(req));

  const fill = await one<{ taken: number }>(
    "select taken from slot_fill where slot_id = $1",
    [slotId],
  );
  const taken = Number(fill?.taken ?? 0);
  const next = slot.capacity + body.delta;
  if (next < 1) {
    throw new HttpError(409, "A shift needs at least one seat.", "CAPACITY_MIN");
  }
  if (next < taken) {
    throw new HttpError(
      409,
      `This shift already has ${taken} people in it.`,
      "CAPACITY_BELOW_TAKEN",
    );
  }

  await one(
    "update slots set capacity = $2, updated_at = now() where id = $1",
    [slotId, next],
  );
  await audit({
    hospitalId: slot.hospital_id,
    actorStaffId: staff.id,
    action: "slot.seats",
    entity: "slot",
    entityId: slotId,
    details: { capacity: next },
  });

  return json({ capacity: next });
}

function mapSlotError(err: unknown, conflictMessage: string): Error {
  if (err instanceof HttpError) return err;
  const pg = err as { code?: string; message?: string };
  if (pg.code === "23505") {
    return new HttpError(409, conflictMessage, "SLOT_CONFLICT");
  }
  if (pg.code === "23514") {
    return new HttpError(409, "That change is not allowed.", "SLOT_CONSTRAINT");
  }
  if (pg.code === "23P01") {
    return new HttpError(
      409,
      "That time overlaps a shift someone already holds.",
      "SLOT_OVERLAP",
    );
  }
  return err instanceof Error ? err : new Error("Could not save the shift.");
}

type ClaimSlotRow = {
  id: string;
  roster_id: string;
  unit_id: string;
  slot_date: string;
  start_at: string;
  end_at: string;
  pay_ngn: number;
  capacity: number;
  visibility: "broadcast" | "targeted";
  is_draft: boolean;
  version: number;
  cancelled_at: string | null;
  roster_slug: string;
  roster_name: string;
  unit_name: string;
  hospital_id: string;
  hospital_name: string;
};

async function claimCore(
  client: DbClient,
  staff: Staff,
  slotId: string,
) {
  const slotResult = await client.query(
    `select s.id, s.roster_id, s.unit_id, s.slot_date::text as slot_date,
            s.start_at, s.end_at, s.pay_ngn, s.capacity, s.visibility, s.is_draft,
            s.version, s.cancelled_at,
            r.slug as roster_slug, r.name as roster_name,
            u.name as unit_name,
            h.id as hospital_id, h.name as hospital_name
     from slots s
     join rosters r on r.id = s.roster_id
     join units u on u.id = s.unit_id
     join hospitals h on h.id = r.hospital_id
     where s.id = $1`,
    [slotId],
  );
  const slot = slotResult.rows[0] as ClaimSlotRow | undefined;
  if (!slot) throw new HttpError(404, "Shift not found.", "SLOT_NOT_FOUND");
  if (!isLaunchRoster(slot.roster_slug)) {
    throw new HttpError(404, "Shift not found.", "SLOT_NOT_FOUND");
  }
  if (slot.cancelled_at) {
    throw new HttpError(409, "This shift has been cancelled.", "SLOT_CANCELLED");
  }
  if (slot.is_draft) {
    throw new HttpError(
      409,
      "This shift has not been published yet.",
      "SLOT_DRAFT",
    );
  }
  if (slot.pay_ngn <= 0) {
    throw new HttpError(
      409,
      "Pay has not been set for this shift yet.",
      "PAY_NOT_SET",
    );
  }

  const access = await client.query(
    `select status, role_on_roster from roster_access
     where roster_id = $1 and staff_id = $2`,
    [slot.roster_id, staff.id],
  );
  const accessRow = access.rows[0] as
    | { status: string; role_on_roster: string }
    | undefined;
  if (
    !accessRow ||
    accessRow.status !== "active" ||
    accessRow.role_on_roster !== "member"
  ) {
    throw new HttpError(
      403,
      "Only active roster members can claim shifts.",
      "NOT_ACTIVE_MEMBER",
    );
  }

  if (slot.visibility === "targeted") {
    const target = await client.query(
      "select 1 from slot_targets where slot_id = $1 and staff_id = $2",
      [slotId, staff.id],
    );
    if (target.rows.length === 0) {
      throw new HttpError(403, "This shift is not available to you.", "NOT_TARGETED");
    }
  }

  const inserted = await client.query(
    `insert into assignments (slot_id, staff_id, status, slot_version_confirmed)
     values ($1, $2, 'booked', $3)
     returning id, status, claimed_at`,
    [slotId, staff.id, slot.version],
  );
  const assignment = inserted.rows[0] as {
    id: string;
    status: string;
    claimed_at: string;
  };

  const fill = await client.query(
    "select taken, capacity from slot_fill where slot_id = $1",
    [slotId],
  );
  const fillRow = fill.rows[0] as { taken: number; capacity: number };

  await audit(
    {
      hospitalId: slot.hospital_id,
      actorStaffId: staff.id,
      action: "assignment.claim",
      entity: "assignment",
      entityId: assignment.id,
      details: {
        slotId,
        rosterId: slot.roster_id,
        unitName: slot.unit_name,
        startAt: slot.start_at,
        payNgn: slot.pay_ngn,
      },
    },
    client,
  );

  return {
    assignmentId: assignment.id,
    slotId,
    status: assignment.status,
    taken: Number(fillRow.taken),
    capacity: Number(fillRow.capacity),
  };
}

function claimErrorMessage(err: unknown): string {
  const pg = err as { code?: string };
  if (pg.code === "23514") return "That shift is already full.";
  if (pg.code === "23P01") return "You already have a shift at that time.";
  if (pg.code === "23505") return "You have already claimed that shift.";
  if (err instanceof HttpError) return err.message;
  return "That shift could not be claimed.";
}

export async function claimSlot(
  req: Request,
  slotId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  try {
    const result = await tx((client) => claimCore(client, staff, slotId));
    return json(result);
  } catch (err) {
    throw new HttpError(
      err instanceof HttpError ? err.status : 409,
      claimErrorMessage(err),
      err instanceof HttpError ? err.code : "CLAIM_FAILED",
    );
  }
}

const bulkClaimSchema = z.object({
  slotIds: z.array(uuid).min(1).max(62),
});

export async function bulkClaim(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(bulkClaimSchema, await readJson(req));
  const uniqueIds = [...new Set(body.slotIds)];

  try {
    const results = await tx(async (client) => {
      const claimed = [];
      for (const slotId of uniqueIds) {
        claimed.push(await claimCore(client, staff, slotId));
      }
      return claimed;
    });
    return json({ claimed: results });
  } catch (err) {
    throw new HttpError(
      err instanceof HttpError ? err.status : 409,
      claimErrorMessage(err),
      err instanceof HttpError ? err.code : "BULK_CLAIM_FAILED",
    );
  }
}

const bulkVacateSchema = z.object({
  slotIds: z.array(uuid).min(1).max(100),
});

type VacatedClaimant = {
  staffId: string;
  fullName: string;
  email: string | null;
};

type VacatedSlot = {
  slotId: string;
  unitName: string;
  rosterName: string;
  startAt: string;
  timezone: string;
  claimants: VacatedClaimant[];
};

export async function bulkVacateSlots(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(bulkVacateSchema, await readJson(req));
  const uniqueIds = [...new Set(body.slotIds)];

  const outcome = await tx(async (client) => {
    const vacated: VacatedSlot[] = [];
    let released = 0;

    for (const slotId of uniqueIds) {
      const slotResult = await client.query(
        `select s.id, s.roster_id, s.start_at, s.cancelled_at,
                r.name as roster_name, h.id as hospital_id, h.timezone,
                u.name as unit_name
         from slots s
         join rosters r on r.id = s.roster_id
         join units u on u.id = s.unit_id
         join hospitals h on h.id = r.hospital_id
         where s.id = $1`,
        [slotId],
      );
      const slot = slotResult.rows[0] as
        | {
            id: string;
            roster_id: string;
            start_at: string;
            cancelled_at: string | null;
            roster_name: string;
            hospital_id: string;
            timezone: string;
            unit_name: string;
          }
        | undefined;

      // Skip slots that no longer exist or were already cancelled.
      if (!slot || slot.cancelled_at) continue;

      await requireRosterAdmin(staff.id, slot.roster_id);

      const claims = await client.query(
        `select a.staff_id, st.full_name, st.email
         from assignments a
         join staff st on st.id = a.staff_id
         where a.slot_id = $1
           and a.status in ('booked','pending_reconfirmation')`,
        [slotId],
      );

      // Nothing to release: the slot is already open.
      if (claims.rows.length === 0) continue;

      await client.query(
        `update assignments
         set status = 'released', released_at = now(), released_by = $2
         where slot_id = $1
           and status in ('booked','pending_reconfirmation')`,
        [slotId, staff.id],
      );

      const claimants: VacatedClaimant[] = claims.rows.map((row) => ({
        staffId: String(row.staff_id),
        fullName: String(row.full_name),
        email: (row.email as string | null) ?? null,
      }));

      for (const claimant of claimants) {
        await notify(
          claimant.staffId,
          "slot_released",
          {
            slotId,
            unitName: slot.unit_name,
            rosterName: slot.roster_name,
            releasedByName: staff.full_name,
            reason: "admin_vacated",
            startAt: slot.start_at,
          },
          client,
        );
      }

      await audit(
        {
          hospitalId: slot.hospital_id,
          actorStaffId: staff.id,
          action: "slot.vacate",
          entity: "slot",
          entityId: slotId,
          details: {
            rosterId: slot.roster_id,
            unitName: slot.unit_name,
            releasedStaffIds: claimants.map((claimant) => claimant.staffId),
          },
        },
        client,
      );

      released += claimants.length;
      vacated.push({
        slotId,
        unitName: slot.unit_name,
        rosterName: slot.roster_name,
        startAt: slot.start_at,
        timezone: slot.timezone,
        claimants,
      });
    }

    return { released, vacated };
  });

  // Email after the transaction commits so a delivery problem cannot roll back
  // the vacancy itself.
  for (const slot of outcome.vacated) {
    for (const claimant of slot.claimants) {
      await emailShiftCancelled({
        to: claimant.email,
        staffName: claimant.fullName,
        unitName: slot.unitName,
        rosterName: slot.rosterName,
        whenLabel: displayDateTime(slot.startAt, slot.timezone),
        reason: "admin_vacated",
      });
    }
  }

  return json({
    ok: true,
    released: outcome.released,
    vacated: outcome.vacated.map((slot) => slot.slotId),
  });
}

const bulkRemoveSchema = z.object({
  slotIds: z.array(uuid).min(1).max(100),
});

/**
 * Delete several open shifts that are still waiting to be covered. Any shift
 * that has picked up an active claim in the meantime fails the whole batch so
 * nobody is silently dropped.
 */
export async function bulkRemoveSlots(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(bulkRemoveSchema, await readJson(req));
  const uniqueIds = [...new Set(body.slotIds)];

  const removed = await tx(async (client) => {
    let count = 0;

    for (const slotId of uniqueIds) {
      const slotResult = await client.query(
        `select s.id, s.roster_id, s.slot_date::text as slot_date, s.start_at,
                s.cancelled_at, h.id as hospital_id, u.name as unit_name
           from slots s
           join rosters r on r.id = s.roster_id
           join hospitals h on h.id = r.hospital_id
           join units u on u.id = s.unit_id
          where s.id = $1
          for update of s`,
        [slotId],
      );
      const slot = slotResult.rows[0] as
        | {
            id: string;
            roster_id: string;
            slot_date: string;
            start_at: string;
            cancelled_at: string | null;
            hospital_id: string;
            unit_name: string;
          }
        | undefined;

      // Already gone or cancelled: treat as removed.
      if (!slot || slot.cancelled_at) continue;

      await requireRosterAdmin(staff.id, slot.roster_id);

      const claimed = await client.query(
        `select 1 from assignments
          where slot_id = $1
            and status in ('booked','pending_reconfirmation','checked_in','completed','no_show')
          limit 1`,
        [slotId],
      );
      if (claimed.rows.length > 0) {
        throw new HttpError(
          409,
          "One of these shifts now has someone assigned. Refresh and try again.",
          "SLOT_HAS_CLAIMS",
        );
      }

      await client.query("delete from slots where id = $1", [slotId]);

      await audit(
        {
          hospitalId: slot.hospital_id,
          actorStaffId: staff.id,
          action: "slot.delete",
          entity: "slot",
          entityId: slotId,
          details: {
            rosterId: slot.roster_id,
            unitName: slot.unit_name,
            slotDate: slot.slot_date,
            startAt: slot.start_at,
            bulk: true,
          },
        },
        client,
      );
      count += 1;
    }

    return count;
  });

  return json({ ok: true, removed });
}

const bulkRestoreSchema = z.object({
  slotIds: z.array(uuid).min(1).max(100),
});

type RestoredClaim = {
  id: string;
  staff_id: string;
  full_name: string;
};

/**
 * Undo a recent bulk "make vacant": put back the people the same admin
 * released from these shifts in the last 30 minutes. Anyone who cannot be put
 * back (seat taken, new overlapping shift, etc.) is skipped rather than
 * blocking the rest.
 */
export async function bulkRestoreSlots(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(bulkRestoreSchema, await readJson(req));
  const uniqueIds = [...new Set(body.slotIds)];

  const outcome = await tx(async (client) => {
    let restored = 0;
    let skipped = 0;

    for (const slotId of uniqueIds) {
      const slotResult = await client.query(
        `select s.id, s.roster_id, s.start_at, s.cancelled_at,
                r.name as roster_name, r.hospital_id, u.name as unit_name
           from slots s
           join rosters r on r.id = s.roster_id
           join units u on u.id = s.unit_id
          where s.id = $1
          for update of s`,
        [slotId],
      );
      const slot = slotResult.rows[0] as
        | {
            id: string;
            roster_id: string;
            start_at: string;
            cancelled_at: string | null;
            roster_name: string;
            hospital_id: string;
            unit_name: string;
          }
        | undefined;
      if (!slot || slot.cancelled_at) continue;

      await requireRosterAdmin(staff.id, slot.roster_id);

      const claims = await client.query(
        `select a.id, a.staff_id, st.full_name
           from assignments a
           join staff st on st.id = a.staff_id
          where a.slot_id = $1
            and a.status = 'released'
            and a.released_by = $2
            and a.released_at > now() - interval '30 minutes'
          order by a.released_at desc`,
        [slotId, staff.id],
      );
      if (claims.rows.length === 0) continue;

      const fill = await client.query(
        "select taken, capacity from slot_fill where slot_id = $1",
        [slotId],
      );
      let taken = Number(fill.rows[0]?.taken ?? 0);
      const capacity = Number(fill.rows[0]?.capacity ?? 0);

      for (const claim of claims.rows as RestoredClaim[]) {
        if (taken >= capacity) {
          skipped += 1;
          continue;
        }
        // Savepoint so one blocked doctor (overlap, duplicate active claim)
        // does not roll back the others.
        await client.query("savepoint restore_claim");
        try {
          const updated = await client.query(
            `update assignments
                set status = 'booked', released_at = null, released_by = null
              where id = $1 and status = 'released'
              returning id`,
            [claim.id],
          );
          await client.query("release savepoint restore_claim");
          if (updated.rows.length === 0) {
            skipped += 1;
            continue;
          }
          taken += 1;
          restored += 1;

          await notify(
            claim.staff_id,
            "slot_restored",
            {
              slotId,
              unitName: slot.unit_name,
              rosterName: slot.roster_name,
              restoredByName: staff.full_name,
              startAt: slot.start_at,
            },
            client,
          );
        } catch {
          await client.query("rollback to savepoint restore_claim");
          skipped += 1;
        }
      }

      await audit(
        {
          hospitalId: slot.hospital_id,
          actorStaffId: staff.id,
          action: "slot.restore",
          entity: "slot",
          entityId: slotId,
          details: {
            rosterId: slot.roster_id,
            unitName: slot.unit_name,
            slotDate: slot.start_at,
          },
        },
        client,
      );
    }

    return { restored, skipped };
  });

  return json({ ok: true, ...outcome });
}

type PublishSlotRow = {
  id: string;
  roster_id: string;
  slot_date: string;
  start_at: string;
  pay_ngn: number;
  cancelled_at: string | null;
  is_draft: boolean;
  visibility: "broadcast" | "targeted";
  roster_name: string;
  hospital_id: string;
  unit_name: string;
};

/**
 * Publish draft shifts, or change who can see live shifts:
 *  - audience "all": every active doctor on the roster can see and claim them.
 *  - audience "selected": only the chosen active doctors can see and claim them
 *    (early access). The admin can later call this again with "all" to open
 *    the same shifts to everyone else.
 * Only doctors who did not already have access are notified.
 */
export async function publishSlots(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(publishSchema, await readJson(req));
  const uniqueIds = [...new Set(body.slotIds)];

  if (body.audience === "selected" && (!body.targetStaffIds || body.targetStaffIds.length === 0)) {
    throw new HttpError(400, "Choose at least one doctor.", "TARGET_REQUIRED");
  }

  const outcome = await tx(async (client) => {
    const result = await client.query(
      `select s.id, s.roster_id, s.slot_date::text as slot_date, s.start_at,
              s.pay_ngn, s.cancelled_at, s.is_draft, s.visibility,
              r.name as roster_name, r.hospital_id, u.name as unit_name
         from slots s
         join rosters r on r.id = s.roster_id
         join units u on u.id = s.unit_id
        where s.id = any($1::uuid[])
        for update of s`,
      [uniqueIds],
    );
    const slots = result.rows as PublishSlotRow[];
    if (slots.length !== uniqueIds.length) {
      throw new HttpError(
        404,
        "One of these shifts no longer exists. Refresh and try again.",
        "SLOT_NOT_FOUND",
      );
    }
    for (const slot of slots) {
      if (slot.cancelled_at) {
        throw new HttpError(
          409,
          "One of these shifts has been cancelled. Refresh and try again.",
          "SLOT_CANCELLED",
        );
      }
      await requireRosterAdmin(staff.id, slot.roster_id);
    }

    // Validate selected doctors once per roster in the batch.
    const targetsByRoster = new Map<string, string[]>();
    if (body.audience === "selected") {
      for (const rosterId of new Set(slots.map((slot) => slot.roster_id))) {
        targetsByRoster.set(
          rosterId,
          await assertActiveTargets(rosterId, body.targetStaffIds ?? []),
        );
      }
    }

    const membersCache = new Map<string, string[]>();
    const activeMembers = async (rosterId: string): Promise<string[]> => {
      let ids = membersCache.get(rosterId);
      if (!ids) {
        const rows = await client.query(
          `select staff_id from roster_access
            where roster_id = $1 and status = 'active' and role_on_roster = 'member'`,
          [rosterId],
        );
        ids = rows.rows.map((row) => String(row.staff_id));
        membersCache.set(rosterId, ids);
      }
      return ids;
    };

    // Current early-access recipients for every slot in the batch.
    const previousTargets = new Map<string, string[]>();
    const targetRows = await client.query(
      "select slot_id, staff_id from slot_targets where slot_id = any($1::uuid[])",
      [uniqueIds],
    );
    for (const row of targetRows.rows as { slot_id: string; staff_id: string }[]) {
      const list = previousTargets.get(row.slot_id) ?? [];
      list.push(row.staff_id);
      previousTargets.set(row.slot_id, list);
    }

    const audience = body.audience;
    const nextVisibility = audience === "selected" ? "targeted" : "broadcast";
    let publishedDrafts = 0;
    let updatedLive = 0;
    let notified = 0;

    for (const slot of slots) {
      const wasDraft = Boolean(slot.is_draft);
      const targetIds = audience === "selected" ? (targetsByRoster.get(slot.roster_id) ?? []) : [];
      const members = await activeMembers(slot.roster_id);

      const hadAccess = new Set<string>(
        wasDraft
          ? []
          : slot.visibility === "broadcast"
            ? members
            : (previousTargets.get(slot.id) ?? []),
      );
      const nextAudience = audience === "selected" ? targetIds : members;
      const toNotify = nextAudience.filter((id) => !hadAccess.has(id));

      await client.query(
        `update slots
            set is_draft = false, visibility = $2, updated_at = now()
          where id = $1`,
        [slot.id, nextVisibility],
      );
      await setTargets(client, slot.id, audience === "selected" ? targetIds : []);

      if (wasDraft) publishedDrafts += 1;
      else updatedLive += 1;

      for (const recipientId of toNotify) {
        await notify(
          recipientId,
          audience === "selected" ? "early_access" : "new_shifts",
          {
            slotId: slot.id,
            unitName: slot.unit_name,
            rosterName: slot.roster_name,
            startAt: slot.start_at,
            payNgn: slot.pay_ngn,
          },
          client,
        );
        notified += 1;
      }

      await audit(
        {
          hospitalId: slot.hospital_id,
          actorStaffId: staff.id,
          action: "slot.publish",
          entity: "slot",
          entityId: slot.id,
          details: {
            rosterId: slot.roster_id,
            unitName: slot.unit_name,
            slotDate: slot.slot_date,
            startAt: slot.start_at,
            audience,
            targetStaffIds: audience === "selected" ? targetIds : [],
            draft: wasDraft,
          },
        },
        client,
      );
    }

    return { publishedDrafts, updatedLive, notified };
  });

  return json({ ok: true, ...outcome });
}
