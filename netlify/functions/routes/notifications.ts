import { one } from "../lib/db.js";
import { requireAuth } from "../lib/auth.js";
import { HttpError, json } from "../lib/http.js";
import { resolveStaff } from "../lib/permissions.js";
import {
  listNotifications,
  unreadNotificationCount,
} from "../lib/notifications.js";

export async function getNotifications(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const [notifications, unread] = await Promise.all([
    listNotifications(staff.id),
    unreadNotificationCount(staff.id),
  ]);
  return json({ notifications, unread });
}

export async function readNotification(
  req: Request,
  notificationId: string,
): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  const updated = await one<{ id: string }>(
    `update notifications set read_at = coalesce(read_at, now())
     where id = $1 and staff_id = $2
     returning id`,
    [notificationId, staff.id],
  );
  if (!updated) {
    throw new HttpError(404, "Notification not found.", "NOT_FOUND");
  }
  return json({ ok: true });
}

export async function readAllNotifications(req: Request): Promise<Response> {
  const user = await requireAuth(req);
  const staff = await resolveStaff(user);
  await one(
    `update notifications set read_at = now()
     where staff_id = $1 and read_at is null`,
    [staff.id],
  );
  return json({ ok: true });
}
