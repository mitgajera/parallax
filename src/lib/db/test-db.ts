import { createSql, type Sql } from "./client";
import { migrate } from "./migrate";

const TEST_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/parallax_test";

export async function connectTestDb(schema: string): Promise<Sql | null> {
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error(`Invalid test schema name: ${schema}`);
  const admin = createSql(TEST_URL, { max: 1 });
  try {
    await admin`SELECT 1`;
  } catch {
    await admin.end({ timeout: 1 });
    return null;
  }
  await admin.unsafe(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  await admin.unsafe(`CREATE SCHEMA ${schema}`);
  await admin.end({ timeout: 5 });

  const db = createSql(TEST_URL, { max: 2, searchPath: schema });
  await migrate(db);
  return db;
}

export async function resetTables(db: Sql): Promise<void> {
  await db`TRUNCATE weekend_commits, alert_events, alerts, opportunities, snapshots, snapshot_hourly, reference_quotes, asset_tokens, assets, recorder_state RESTART IDENTITY CASCADE`;
}
