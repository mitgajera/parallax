import postgres from "postgres";
import { z } from "zod";

export type Sql = postgres.Sql;

const databaseUrlSchema = z.string().regex(/^postgres(ql)?:\/\//, "DATABASE_URL must be a postgres connection string");

let shared: Sql | null = null;

export function createSql(url: string, options: { max?: number; searchPath?: string } = {}): Sql {
  return postgres(databaseUrlSchema.parse(url), {
    max: options.max ?? 5,
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 15,
    onnotice: () => {},
    ...(options.searchPath ? { connection: { search_path: options.searchPath } } : {}),
  });
}

export function sql(): Sql {
  if (!shared) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    shared = createSql(url);
  }
  return shared;
}
