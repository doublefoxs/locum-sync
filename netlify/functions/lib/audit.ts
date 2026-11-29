import { getSql, type DbClient } from "./db.js";

type AuditInput = {
  hospitalId: string | null;
  actorStaffId: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
};

export async function audit(
  input: AuditInput,
  client?: DbClient,
): Promise<void> {
  const query = `insert into audit_log
    (hospital_id, actor_staff_id, action, entity, entity_id, details)
    values ($1, $2, $3, $4, $5, $6::jsonb)`;
  const params = [
    input.hospitalId,
    input.actorStaffId,
    input.action,
    input.entity,
    input.entityId ?? null,
    JSON.stringify(input.details ?? {}),
  ];

  if (client) {
    await client.query(query, params);
  } else {
    await getSql().query(query, params);
  }
}
