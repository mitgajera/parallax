import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Sql } from "./client";

export const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

export async function migrate(db: Sql, dir = MIGRATIONS_DIR): Promise<string[]> {
  await db`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
  const files = (await readdir(dir)).filter((file) => file.endsWith(".sql")).sort();
  const applied = new Set((await db<{ name: string }[]>`SELECT name FROM schema_migrations`).map((row) => row.name));
  const ran: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const body = await readFile(path.join(dir, file), "utf8");
    await db.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
    });
    ran.push(file);
  }
  return ran;
}
