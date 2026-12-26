import { z } from "zod";
import { many, one } from "../lib/db.js";
import {
  issueDeskQrToken,
  issueDeskSession,
  requireDeskSession,
  verifyDeviceSecret,
} from "../lib/deskAuth.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import { listDeskFeed, listDeskShifts } from "../lib/attendance.js";
import { loadBoard } from "../lib/board.js";
import { monthBounds } from "../lib/time.js";
import { isLaunchRoster } from "../lib/env.js";

const uuid = z
  .string()
  .trim()
  .regex(/^[0-9a-f-]{36}$/i, "Invalid id");

const loginSchema = z.object({
  deviceId: uuid,
  secret: z.string().trim().min(6, "Enter the desk device secret."),
});

type DeskDeviceRow = {
  id: string;
  hospital_id: string;
  name: string;
  secret_hash: string;
  active: boolean;
};

export async function deskLogin(req: Request): Promise<Response> {
  const body = parseBody(loginSchema, await readJson(req));
  // Secrets are base64url, so any whitespace came from a copy/paste.
  const deviceId = body.deviceId.replace(/\s+/g, "");
  const secret = body.secret.replace(/\s+/g, "");
  const device = await one<DeskDeviceRow>(
    `select id, hospital_id, name, secret_hash, active
     from desk_devices where id = $1`,
    [deviceId],
  );
  if (!device) {
    throw new HttpError(
      401,
      "No desk device matches that ID. Copy the Device ID from Admin → Desk devices.",
      "DESK_LOGIN_FAILED",
    );
  }
  if (!device.active) {
    throw new HttpError(
      403,
      "This desk device is disabled. Ask an admin to enable it in Admin → Desk devices.",
      "DESK_DEVICE_DISABLED",
    );
  }
  if (!verifyDeviceSecret(secret, device.secret_hash)) {
    throw new HttpError(
      401,
      "That device secret is not correct. Copy the one-time secret exactly, or use Rotate secret to set a new one.",
      "DESK_LOGIN_FAILED",
    );
  }
  await one("update desk_devices set last_seen_at = now() where id = $1", [device.id]);

  return json({
    token: await issueDeskSession(device.id, device.secret_hash),
    device: {
      id: device.id,
      name: device.name,
      hospitalId: device.hospital_id,
    },
  });
}

export async function deskToken(req: Request): Promise<Response> {
  const session = await requireDeskSession(req);
  await one("update desk_devices set last_seen_at = now() where id = $1", [session.deviceId]);
  return json(await issueDeskQrToken(session));
}

export async function deskFeed(req: Request): Promise<Response> {
  const session = await requireDeskSession(req);
  const [hospital, feed, shifts, rosters] = await Promise.all([
    one<{ name: string }>("select name from hospitals where id = $1", [session.hospitalId]),
    listDeskFeed(session.hospitalId),
    listDeskShifts(session.hospitalId),
    many<{ id: string; name: string; slug: string }>(
      `select id, name, slug
       from rosters
       where hospital_id = $1 and archived_at is null
       order by name`,
      [session.hospitalId],
    ),
  ]);
  await one("update desk_devices set last_seen_at = now() where id = $1", [session.deviceId]);

  return json({
    hospitalName: hospital?.name ?? "Locum Sync",
    deviceName: session.name,
    feed,
    shifts,
    rosters: rosters.filter((r) => isLaunchRoster(r.slug)),
  });
}

export async function deskBoard(req: Request): Promise<Response> {
  const session = await requireDeskSession(req);
  const url = new URL(req.url);
  const rosterId = (url.searchParams.get("rosterId") ?? "").trim();
  const month = (url.searchParams.get("month") ?? "").trim();

  if (!rosterId) {
    throw new HttpError(400, "rosterId is required.", "VALIDATION_ERROR");
  }
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new HttpError(400, "month must be YYYY-MM.", "VALIDATION_ERROR");
  }

  const roster = await one<{
    id: string;
    name: string;
    slug: string;
    hospital_id: string;
    hospital_name: string;
    timezone: string;
  }>(
    `select r.id, r.name, r.slug, h.id as hospital_id, h.name as hospital_name, h.timezone
     from rosters r
     join hospitals h on h.id = r.hospital_id
     where r.id = $1 and r.archived_at is null`,
    [rosterId],
  );
  if (!roster || roster.hospital_id !== session.hospitalId) {
    throw new HttpError(404, "Roster not found.", "ROSTER_NOT_FOUND");
  }
  if (!isLaunchRoster(roster.slug)) {
    throw new HttpError(404, "Roster not found.", "ROSTER_NOT_FOUND");
  }

  const { from, to } = monthBounds(month);
  const board = await loadBoard({
    staffId: "00000000-0000-0000-0000-000000000000",
    rosterId: roster.id,
    from,
    to,
    admin: true,
    roster,
  });

  // Desk is read-only: no management actions. Draft shifts are not live yet,
  // so the front desk must never see them either.
  board.slots = board.slots.filter((slot) => !slot.isDraft);
  board.canManage = false;
  board.me = { staffId: "" };

  await one("update desk_devices set last_seen_at = now() where id = $1", [session.deviceId]);
  return json(board);
}
