import { connection } from "next/server";
import { Suspense } from "react";
import { sql } from "@/lib/db/client";
import { formatNyTime } from "@/lib/format";
import { getLastRecordedAt } from "@/lib/queries/board";

async function loadLastRecordedAt(): Promise<number | null | "error"> {
  try {
    return await getLastRecordedAt(sql());
  } catch {
    return "error";
  }
}

async function LastSnapshot() {
  await connection();
  const latest = await loadLastRecordedAt();
  if (latest === "error") return <span>Snapshot status unavailable</span>;
  return <span className="num">{latest ? `Last snapshot ${formatNyTime(latest)}` : "No snapshots yet"}</span>;
}

export function ProvenanceFooter() {
  return (
    <footer className="mt-auto border-t">
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          Data by{" "}
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            CoinGecko API
          </a>
          . Reference prices by Finnhub. Execution quotes by Jupiter.
        </p>
        <Suspense fallback={<span>Loading snapshot status</span>}>
          <LastSnapshot />
        </Suspense>
      </div>
    </footer>
  );
}
