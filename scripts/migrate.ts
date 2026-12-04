import { createSql } from "@/lib/db/client";
import { migrate } from "@/lib/db/migrate";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const db = createSql(url, { max: 1 });
  try {
    const ran = await migrate(db);
    console.log(ran.length ? `Applied: ${ran.join(", ")}` : "Database is up to date");
  } finally {
    await db.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
