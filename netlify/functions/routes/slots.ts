import { z } from "zod";
import { one, tx, type DbClient } from "../lib/db.js";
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
  visibility: z.enum(["broadcast", "targeted"]),
  targetStaffId: uuid.nullable().optional(),
});

const slotPatchSchema = z.object({
  startTime: z.string().regex(timePattern, "Start time must be HH:MM").optional(),
  durationMinutes: z.number().int().min(1).max(2880).optional(),
  payNgn: z.number().int().min(0).max(100_000_000).optional(),
  capacity: z.number().int().min(1).max(50).optional(),
  visibility: z.enum(["broadcast", "targeted"]).optional(),
  targetStaffId: uuid.nullable().optional(),
});

const bulkSchema = z.object({
  rosterId: uuid,
  unitId: uuid,
  dates: z.array(z.string().regex(datePattern)).min(1).max(62),
  payNgn: z.number().int().min(0).max(100_000_000).optional(),
  capacity: z.number().int().min(1).max(50).optional(),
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

async function requireTargetMember(staffId: string, rosterId: string) {
  const access = await one<{ status: string; role_on_roster: string }>(
    `select status, role_on_roster from roster_access
     where roster_id = $1 and staff_id = $2`,
    [rosterId, staffId],
  );
  if (!access || access.status !== "active" || access.role_on_roster !== "member") {
    throw new HttpError(
      400,
      "Targeted shifts must be shared with an active roster member.",
      "TARGET_NOT_MEMBER",
    );
  }
}

async function setTarget(
  client: DbClient | null,
  slotId: string,
  staffId: string | null,
) {
  const run = async (sql: string, params: unknown[]) => {
    if (client) await client.query(sql, params);
    else await one(sql, params);
  };
  await run("delete from slot_targets where slot_id = $1", [slotId]);
  if (staffId) {
    await run(
      "insert into slot_targets (slot_id, staff_id) values ($1, $2)",
      [slotId, staffId],
    );
  }
}

export async function createSlot(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(slotSchema, await readJson(req));
  const unit = await loadUnitForSlot(body.unitId);
  await requireRosterAdmin(staff.id, unit.roster_id);

  if (body.visibility === "targeted") {
    if (!body.targetStaffId) {
      throw new HttpError(400, "Choose who this shift is for.", "TARGET_REQUIRED");
    }
    await requireTargetMember(body.targetStaffId, unit.roster_id);
  }

  const start = zonedStart(body.slotDate, body.startTime, unit.timezone);
  const end = endAt(start, body.durationMinutes);

  let created: { id: string } | null;
  try {
    created = await one<{ id: string }>(
      `insert into slots
        (roster_id, unit_id, slot_date, start_at, end_at, pay_ngn,
         capacity, visibility, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       returning id`,
      [
        unit.roster_id,
        unit.id,
        body.slotDate,
        start.toISOString(),
        end.toISOString(),
        body.payNgn,
        body.capacity,
        body.visibility,
        staff.id,
      ],
    );
  } catch (err) {
    throw mapSlotError(err, "That unit already has a shift at this time.");
  }

  if (!created) throw new HttpError(500, "Could not create the shift.", "SLOT_CREATE");

  if (body.visibility === "targeted" && body.targetStaffId) {
    await setTarget(null, created.id, body.targetStaffId);
    await notify(body.targetStaffId, "urgent_share", {
      slotId: created.id,
      unitName: unit.name,
      rosterName: unit.roster_name,
      startAt: start.toISOString(),
      payNgn: body.payNgn,
    });
  }

  await audit({
    hospitalId: unit.hospital_id,
    actorStaffId: staff.id,
    action: "slot.create",
    entity: "slot",
    entityId: created.id,
    details: { ...body, rosterId: unit.roster_id },
  });

  return json({ slot: created }, { status: 201 });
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

  const created = await tx(async (client) => {
    let count = 0;
    for (const date of body.dates) {
      const start = zonedStart(
        date,
        String(unit.default_start).slice(0, 5),
        unit.timezone,
      );
      const end = endAt(start, unit.default_duration_minutes);
      const result = await client.query(
        `insert into slots
          (roster_id, unit_id, slot_date, start_at, end_at, pay_ngn,
           capacity, visibility, created_by)
         values ($1, $2, $3, $4, $5, $6, $7, 'broadcast', $8)
         on conflict (unit_id, slot_date, start_at) do nothing
         returning id`,
        [
          unit.roster_id,
          unit.id,
          date,
          start.toISOString(),
          end.toISOString(),
          payNgn,
          capacity,
          staff.id,
        ],
      );
      count += result.rows.length;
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
          created: count,
        },
      },
      client,
    );

    return count;
  });

  return json({ created });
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
            s.start_at, s.end_at, s.pay_ngn, s.capacity, s.visibility,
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

  let targetId: string | null | undefined = body.targetStaffId;
  const nextVisibility =
    body.visibility ?? (body.targetStaffId ? "targeted" : undefined);
  if (nextVisibility === "targeted") {
    if (!targetId) {
      const existing = await one<{ staff_id: string }>(
        "select staff_id from slot_targets where slot_id = $1 limit 1",
        [slotId],
      );
      targetId = existing?.staff_id ?? null;
      if (!targetId) {
        throw new HttpError(400, "Choose who this shift is for.", "TARGET_REQUIRED");
      }
    }
    await requireTargetMember(targetId, slot.roster_id);
  }
  if (nextVisibility === "broadcast") targetId = null;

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

      if (targetId !== undefined) {
        await setTarget(client, slotId, targetId);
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
      "select 1 from assignments where slot_id = $1 limit 1",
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
            s.start_at, s.end_at, s.pay_ngn, s.capacity, s.visibility,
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
