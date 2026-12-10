import { connection } from "next/server";
import { Suspense } from "react";
import { sql } from "@/lib/db/client";
import { formatNyTime } from "@/lib/format";
import { getLastRecordedAt } from "@/lib/queries/board";
import { ParallaxMark } from "./parallax-mark";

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
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden className={latest ? "size-1.5 rounded-full bg-live" : "size-1.5 rounded-full bg-drift"} />
      <span className="num">{latest ? `Last snapshot ${formatNyTime(latest)}` : "No snapshots yet"}</span>
    </span>
  );
}

const SOURCES = [
  { name: "CoinGecko API", role: "token prices and liquidity", href: "https://www.coingecko.com/en/api" },
  { name: "Finnhub", role: "real stock prices", href: "https://finnhub.io" },
  { name: "Jupiter", role: "execution quotes", href: "https://jup.ag" },
];

export function ProvenanceFooter() {
  return (
    <footer className="mt-auto px-4 pt-12 pb-6 sm:px-6">
      <div className="panel mx-auto flex max-w-7xl flex-col gap-6 p-6 text-sm sm:p-8 md:flex-row md:items-end md:justify-between">
        <div className="flex max-w-md flex-col gap-3">
          <span className="flex items-center gap-2 font-semibold tracking-[-0.03em]">
            <ParallaxMark className="size-5" />
            Parallax
          </span>
          <p className="text-muted-foreground">
            The real price of every tokenized stock on Solana. Built for the Long Tail hackathon. Not financial advice.
          </p>
        </div>
        <div className="flex flex-col gap-3 md:items-end">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground md:justify-end">
            {SOURCES.map((source) => (
              <li key={source.name}>
                <a
                  href={source.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  {source.name === "CoinGecko API" ? "Data by CoinGecko API" : source.name}
                </a>{" "}
                {source.role}
              </li>
            ))}
          </ul>
          <div className="text-xs text-muted-foreground">
            <Suspense fallback={<span>Loading snapshot status…</span>}>
              <LastSnapshot />
            </Suspense>
          </div>
        </div>
      </div>
    </footer>
  );
}
