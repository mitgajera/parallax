import { sql } from "@/lib/db/client";

export async function loadPricedAt(): Promise<number | null> {
  try {
    const [row] = await sql()<{ at: Date | null }[]>`SELECT max(observed_at) AS at FROM snapshots`;
    return row?.at ? row.at.getTime() : null;
  } catch {
    return null;
  }
}
