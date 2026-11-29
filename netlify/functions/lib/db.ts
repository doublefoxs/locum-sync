import {
  neon,
  neonConfig,
  Pool,
  type NeonQueryFunction,
} from "@neondatabase/serverless";
import ws from "ws";
import { databaseUrl } from "./env.js";

neonConfig.webSocketConstructor = ws;

export type DbClient = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[] }>;
};

let sqlClient: NeonQueryFunction<false, false> | null = null;
let pool: Pool | null = null;

export function getSql(): NeonQueryFunction<false, false> {
  if (!sqlClient) {
    sqlClient = neon(databaseUrl());
  }
  return sqlClient;
}

export function getPool(): Pool {
  if (!pool) {
    pool = new Pool({ connectionString: databaseUrl() });
  }
  return pool;
}

export async function many<T = Record<string, unknown>>(
  query: string,
  params: unknown[] = [],
): Promise<T[]> {
  const rows = await getSql().query(query, params);
  return rows as T[];
}

export async function one<T = Record<string, unknown>>(
  query: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await getSql().query(query, params);
  return (rows[0] as T | undefined) ?? null;
}

export async function tx<T>(
  fn: (client: DbClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    const result = await fn(client as unknown as DbClient);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
