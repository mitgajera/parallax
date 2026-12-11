import { RollingNumber } from "@/components/rolling-number";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { isTradable } from "@/components/board/board-model";
import { loadBoard, loadFeaturedTrace } from "@/lib/queries/load-board";
import { HeroPulse } from "./hero-pulse";
import { TraceChart } from "./trace-chart";

async function HeroStats() {
  await connection();
  const board = await loadBoard();
  if (board.status !== "ok") return null;
  const stats = [
    { value: board.rows.length, label: "tokens tracked" },
    { value: board.rows.filter(isTradable).length, label: "tradable gaps now" },
    { value: new Set(board.rows.map((row) => row.issuerName)).size, label: "issuers compared" },
  ];
  return (
    <dl className="grid grid-cols-3 gap-4 border-t pt-6">
      {stats.map((stat) => (
        <div key={stat.label} className="flex flex-col gap-1">
          <dt className="order-2 text-xs text-muted-foreground">{stat.label}</dt>
          <dd className="num order-1 text-2xl font-medium tracking-tight sm:text-3xl"><RollingNumber value={stat.value.toLocaleString("en-US")} /></dd>
        </div>
      ))}
    </dl>
  );
}

async function HeroChart() {
  await connection();
  const trace = await loadFeaturedTrace();
  if (!trace) return null;
  return <TraceChart trace={trace} />;
}

const BUTTON =
  "inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-medium transition-[background-color,transform] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none active:scale-[0.98]";

export function LandingHero() {
  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6">
      <div className="panel grid overflow-hidden lg:grid-cols-[1fr_1.1fr]">
        <div className="flex flex-col justify-between gap-10 p-6 sm:p-10">
          <div className="flex flex-col gap-6">
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-muted px-3 py-1 text-xs text-muted-foreground">
              <span aria-hidden className="size-1.5 rounded-full bg-live" />
              Live on Solana, priced every minute
            </span>
            <h1 className="max-w-[13ch] text-[2.75rem] leading-[0.95] font-semibold tracking-[-0.045em] text-balance sm:text-6xl">
              The real price of every tokenized stock.
            </h1>
            <p className="max-w-[46ch] text-base text-pretty text-muted-foreground">
              Tokens trade all week. The real share trades 32.5 hours of it. Parallax shows the gap, whether it is real, and what is left after
              costs.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href="/markets" className={`${BUTTON} bg-primary text-primary-foreground hover:bg-primary/85`}>
                Open Markets
                <ArrowRight aria-hidden className="size-4" />
              </Link>
              <Link href="/opportunities" className={`${BUTTON} bg-muted hover:bg-secondary/70`}>
                See tradable gaps
              </Link>
            </div>
          </div>
          <Suspense fallback={<div aria-hidden className="h-[74px] rounded-xl shimmer" />}>
            <HeroStats />
          </Suspense>
        </div>
        <div className="flex flex-col gap-8 border-t bg-raised p-6 sm:p-10 lg:border-t-0 lg:border-l">
          <Suspense fallback={<div aria-hidden className="h-72 rounded-xl shimmer" />}>
            <HeroChart />
          </Suspense>
          <Suspense fallback={<div aria-hidden className="h-80 rounded-xl shimmer" />}>
            <HeroPulse />
          </Suspense>
        </div>
      </div>
    </section>
  );
}
