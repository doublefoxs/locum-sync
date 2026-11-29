import { z } from "zod";
import { one } from "../lib/db.js";
import {
  issueDeskQrToken,
  issueDeskSession,
  requireDeskSession,
  verifyDeviceSecret,
} from "../lib/deskAuth.js";
import { HttpError, json, parseBody, readJson } from "../lib/http.js";
import { listDeskFeed, listDeskShifts } from "../lib/attendance.js";

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "Invalid id");

const loginSchema = z.object({
  deviceId: uuid,
  secret: z.string().min(6, "Enter the desk device secret."),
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
  const device = await one<DeskDeviceRow>(
    `select id, hospital_id, name, secret_hash, active
     from desk_devices where id = $1`,
    [body.deviceId],
  );
  if (!device || !device.active || !verifyDeviceSecret(body.secret, device.secret_hash)) {
    throw new HttpError(401, "Desk device credentials are not valid.", "DESK_LOGIN_FAILED");
  }
  await one("update desk_devices set last_seen_at = now() where id = $1", [device.id]);

  return json({
    token: await issueDeskSession(device.id),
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
  const [hospital, feed, shifts] = await Promise.all([
    one<{ name: string }>("select name from hospitals where id = $1", [session.hospitalId]),
    listDeskFeed(session.hospitalId),
    listDeskShifts(session.hospitalId),
  ]);
  await one("update desk_devices set last_seen_at = now() where id = $1", [session.deviceId]);

  return json({
    hospitalName: hospital?.name ?? "Locum Sync",
    deviceName: session.name,
    feed,
    shifts,
  });
}
