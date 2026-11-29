import { randomBytes } from "node:crypto";
import { z } from "zod";
import { requireAuth } from "../lib/auth.js";
import { audit } from "../lib/audit.js";
import { many, one } from "../lib/db.js";
import { hashDeviceSecret } from "../lib/deskAuth.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import { getHospitalRoles, isSuperAdmin, resolveStaff } from "../lib/permissions.js";

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "Invalid id");

const createSchema = z.object({
  name: z.string().trim().min(1, "Enter a device name.").max(80),
  hospitalId: uuid,
});

const patchSchema = z.object({ active: z.boolean() });

type DeviceRow = {
  id: string;
  hospital_id: string;
  name: string;
  active: boolean;
  last_seen_at: string | null;
  created_at: string;
  hospital_name?: string;
};

async function requireAnySuperAdmin(staffId: string): Promise<void> {
  const roles = await getHospitalRoles(staffId);
  if (!roles.some((role) => role.role === "super_admin")) {
    throw new HttpError(403, "Super admin access required.", "FORBIDDEN");
  }
}

async function assertHospitalSuperAdmin(
  staffId: string,
  hospitalId: string,
): Promise<void> {
  if (!(await isSuperAdmin(staffId, hospitalId))) {
    throw new HttpError(403, "Super admin access required for this hospital.", "FORBIDDEN");
  }
}

async function loadDevice(deviceId: string): Promise<DeviceRow> {
  const row = await one<DeviceRow>(
    `select dd.id, dd.hospital_id, dd.name, dd.active, dd.last_seen_at, dd.created_at,
            h.name as hospital_name
     from desk_devices dd
     join hospitals h on h.id = dd.hospital_id
     where dd.id = $1`,
    [deviceId],
  );
  if (!row) {
    throw new HttpError(404, "Desk device not found.", "DESK_DEVICE_NOT_FOUND");
  }
  return row;
}

function publicDevice(row: DeviceRow) {
  return {
    id: row.id,
    name: row.name,
    hospitalId: row.hospital_id,
    hospitalName: row.hospital_name ?? null,
    active: row.active,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
  };
}

export async function listAdminDeskDevices(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  await requireAnySuperAdmin(staff.id);

  const rows = await many<DeviceRow>(
    `select dd.id, dd.hospital_id, dd.name, dd.active, dd.last_seen_at, dd.created_at,
            h.name as hospital_name
     from desk_devices dd
     join hospitals h on h.id = dd.hospital_id
     where exists (
       select 1 from hospital_roles hr
       where hr.staff_id = $1 and hr.hospital_id = dd.hospital_id and hr.role = 'super_admin'
     )
     order by h.name asc, dd.name asc`,
    [staff.id],
  );

  return json({ devices: rows.map(publicDevice) });
}

export async function createAdminDeskDevice(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(createSchema, await readJson(req));
  await assertHospitalSuperAdmin(staff.id, body.hospitalId);

  const secret = randomBytes(24).toString("base64url");
  const row = await one<DeviceRow>(
    `insert into desk_devices (hospital_id, name, secret_hash)
     values ($1, $2, $3)
     returning id, hospital_id, name, active, last_seen_at, created_at`,
    [body.hospitalId, body.name, hashDeviceSecret(secret)],
  );
  if (!row) {
    throw new HttpError(500, "Could not create the desk device.", "CREATE_FAILED");
  }

  await audit({
    hospitalId: body.hospitalId,
    actorStaffId: staff.id,
    action: "desk_device.create",
    entity: "desk_device",
    entityId: row.id,
    details: { name: row.name },
  });

  return json({ device: publicDevice(row), secret }, { status: 201 });
}

export async function rotateAdminDeskDevice(
  req: Request,
  deviceId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const existing = await loadDevice(deviceId);
  await assertHospitalSuperAdmin(staff.id, existing.hospital_id);

  const secret = randomBytes(24).toString("base64url");
  const row = await one<DeviceRow>(
    `update desk_devices set secret_hash = $2
     where id = $1
     returning id, hospital_id, name, active, last_seen_at, created_at`,
    [deviceId, hashDeviceSecret(secret)],
  );
  if (!row) {
    throw new HttpError(500, "Could not rotate the desk device secret.", "UPDATE_FAILED");
  }

  await audit({
    hospitalId: row.hospital_id,
    actorStaffId: staff.id,
    action: "desk_device.rotate_secret",
    entity: "desk_device",
    entityId: row.id,
    details: { name: row.name },
  });

  return json({ device: publicDevice(row), secret });
}

export async function updateAdminDeskDevice(
  req: Request,
  deviceId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const body = parseBody(patchSchema, await readJson(req));
  const existing = await loadDevice(deviceId);
  await assertHospitalSuperAdmin(staff.id, existing.hospital_id);

  const row = await one<DeviceRow>(
    `update desk_devices set active = $2
     where id = $1
     returning id, hospital_id, name, active, last_seen_at, created_at`,
    [deviceId, body.active],
  );
  if (!row) {
    throw new HttpError(500, "Could not update the desk device.", "UPDATE_FAILED");
  }

  await audit({
    hospitalId: row.hospital_id,
    actorStaffId: staff.id,
    action: body.active ? "desk_device.enable" : "desk_device.disable",
    entity: "desk_device",
    entityId: row.id,
    details: { name: row.name },
  });

  return json({ device: publicDevice(row) });
}
