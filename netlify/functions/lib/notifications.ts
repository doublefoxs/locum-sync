import { getSql, many, one, type DbClient } from "./db.js";

export type Notification = {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  created_at: string;
  read_at: string | null;
};

export async function notify(
  staffId: string,
  type: string,
  payload: Record<string, unknown>,
  client?: DbClient,
): Promise<void> {
  const query = `insert into notifications (staff_id, type, payload)
    values ($1, $2, $3::jsonb)`;
  const params = [staffId, type, JSON.stringify(payload)];
  if (client) {
    await client.query(query, params);
  } else {
    await getSql().query(query, params);
  }
}

export async function listNotifications(
  staffId: string,
): Promise<Notification[]> {
  return many<Notification>(
    `select id, type, payload, created_at, read_at
     from notifications
     where staff_id = $1
     order by created_at desc
     limit 60`,
    [staffId],
  );
}

export async function unreadNotificationCount(
  staffId: string,
): Promise<number> {
  const row = await one<{ count: string }>(
    `select count(*)::text as count
     from notifications
     where staff_id = $1 and read_at is null`,
    [staffId],
  );
  return Number(row?.count ?? 0);
}
