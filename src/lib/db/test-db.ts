import { createSql, type Sql } from "./client";
import { migrate } from "./migrate";

const TEST_URL = process.env.TEST_DATABASE_URL ?? "postgres://postgres:postgres@localhost:54329/parallax_test";

export async function connectTestDb(): Promise<Sql | null> {
  const db = createSql(TEST_URL, { max: 2 });
  try {
    await db`SELECT 1`;
  } catch {
    await db.end({ timeout: 1 });
    return null;
  }
  await db`DROP SCHEMA public CASCADE`;
  await db`CREATE SCHEMA public`;
  await migrate(db);
  return db;
}

export async function resetTables(db: Sql): Promise<void> {
  await db`TRUNCATE snapshots, reference_quotes, asset_tokens, assets, recorder_state RESTART IDENTITY CASCADE`;
}
