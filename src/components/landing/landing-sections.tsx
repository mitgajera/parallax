import {
  ArrowRight,
  ArrowUpRight,
  BellRing,
  BriefcaseBusiness,
  CalendarClock,
  Clock3,
  Coins,
  Crosshair,
  LayoutGrid,
  Medal,
  Radar,
  Scale,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { LIQUID_GROUP_USD, groupByAsset } from "@/components/board/board-model";
import { TokenLogo } from "@/components/token-logo";
import { loadBoard } from "@/lib/queries/load-board";
import { cn } from "@/lib/utils";

const STEPS = [
  {
    icon: Coins,
    title: "Price the token",
    body: "Every verified tokenized stock on Solana, per issuer, from CoinGecko's onchain markets. Lookalike mints are never priced.",
  },
  {
    icon: Clock3,
    title: "Price the real share",
    body: "The real share from Finnhub, with the market calendar. A gap only counts as tradable while the real market is open.",
  },
  {
    icon: Scale,
    title: "Net it after costs",
    body: "Live Jupiter quotes give slippage at every size. You see gross gap, costs, net edge and how much can actually be filled.",
  },
];

interface Feature {
  href: string;
  icon: LucideIcon;
  title: string;
  body: string;
  className?: string;
}

const FEATURES: Feature[] = [
  {
    href: "/opportunities",
    icon: Crosshair,
    title: "Opportunities",
    body: "Gaps you can act on right now, netted for fees and slippage, with the largest size that still pays.",
  },
  {
    href: "/radar",
    icon: Radar,
    title: "Liquidation Radar",
    body: "Kamino loans backed by tokenized stocks that get liquidated if the market opens lower, read live from Solana.",
  },
  {
    href: "/weekend",
    icon: CalendarClock,
    title: "Weekend Signal",
    className: "md:col-span-2",
    body: "Tokens trade while Wall Street sleeps. We commit the implied Monday open on Solana before the bell, then score it.",
  },
  {
    href: "/issuers",
    icon: Medal,
    title: "Issuer Tracking Score",
    body: "Which issuer's token tracks the real share best, scored from our own open-market snapshots.",
  },
  {
    href: "/holdings",
    icon: BriefcaseBusiness,
    title: "Holdings",
    body: "Paste a wallet to see your stocks at token price and real price, and catch impostor tokens.",
  },
  {
    href: "/alerts",
    icon: BellRing,
    title: "Alerts",
    className: "md:col-span-2",
    body: "A Telegram message when a gap opens during market hours and the size can be filled.",
  },
];

const SOURCES = [
  { name: "CoinGecko", role: "Onchain token prices, liquidity, the verified asset registry and logos" },
  { name: "Finnhub", role: "Real share prices and the US market calendar" },
  { name: "Jupiter", role: "Executable quotes, slippage by size and swaps" },
  { name: "Solana", role: "Wallet reads, Kamino positions and our signed weekend forecasts" },
];

function SectionHeading({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <p className="text-xs font-medium tracking-[0.08em] text-muted-foreground uppercase">{eyebrow}</p>
      <h2 className="text-3xl leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-4xl">{title}</h2>
      {body && <p className="text-pretty text-muted-foreground">{body}</p>}
    </div>
  );
}

export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading" className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-20 sm:px-6">
      <div id="how-heading">
        <SectionHeading
          eyebrow="How it works"
          title="A gap is only real if the market is open and you can fill it."
          body="Most dashboards show a premium and stop there. Parallax checks the clock and the order book before calling anything an opportunity."
        />
      </div>
      <ol className="grid gap-4 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <li key={step.title} className="panel group relative flex flex-col gap-4 overflow-hidden p-6 transition-transform duration-200 hover:-translate-y-0.5">
            <span aria-hidden className="num absolute -top-4 right-4 text-[6rem] leading-none font-semibold text-foreground/[0.04]">
              {index + 1}
            </span>
            <span className="inline-flex size-10 items-center justify-center rounded-xl bg-foreground text-background">
              <step.icon aria-hidden className="size-5" />
            </span>
            <h3 className="text-lg font-semibold tracking-tight">{step.title}</h3>
            <p className="text-sm text-pretty text-muted-foreground">{step.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

async function MarketLogos() {
  await connection();
  const board = await loadBoard();
  if (board.status !== "ok") return null;
  const groups = groupByAsset(board.rows)
    .filter((group) => group.liquidityUsd >= LIQUID_GROUP_USD)
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  const shown = groups.slice(0, 10);
  return (
    <div className="flex items-center gap-3">
      <div className="flex -space-x-2.5">
        {shown.map((group, index) => (
          <span key={group.rwaId} className="rise-in rounded-full ring-[3px] ring-background" style={{ animationDelay: `${index * 50}ms` }}>
            <TokenLogo src={group.image} ticker={group.ticker} size={36} />
          </span>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        <span className="num font-medium text-foreground">{groups.length}</span> liquid companies,{" "}
        <span className="num font-medium text-foreground">{board.rows.length}</span> tokens
      </p>
    </div>
  );
}

function FeatureCard({ feature }: { feature: Feature }) {
  return (
    <Link
      href={feature.href}
      className={cn(
        "panel group flex flex-col gap-3 p-6 outline-none transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_0_0_1px_var(--input),0_12px_32px_rgb(0_0_0/0.06)] focus-visible:ring-2 focus-visible:ring-ring",
        feature.className,
      )}
    >
      <span className="flex items-center justify-between">
        <span className="inline-flex size-10 items-center justify-center rounded-xl bg-muted text-foreground transition-colors group-hover:bg-foreground group-hover:text-background">
          <feature.icon aria-hidden className="size-5" />
        </span>
        <ArrowUpRight aria-hidden className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
      </span>
      <h3 className="text-lg font-semibold tracking-tight">{feature.title}</h3>
      <p className="text-sm text-pretty text-muted-foreground">{feature.body}</p>
    </Link>
  );
}

export function FeatureTour() {
  return (
    <section aria-labelledby="tour-heading" className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-20 sm:px-6">
      <div id="tour-heading">
        <SectionHeading eyebrow="What's inside" title="One terminal for the whole tokenized stock market." />
      </div>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Link
          href="/markets"
          className="panel group flex flex-col justify-between gap-8 bg-foreground p-6 text-background outline-none transition-transform duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:col-span-2 lg:row-span-2 sm:p-8"
        >
          <span className="flex items-center justify-between">
            <span className="inline-flex size-10 items-center justify-center rounded-xl bg-background/10">
              <LayoutGrid aria-hidden className="size-5" />
            </span>
            <ArrowUpRight aria-hidden className="size-5 opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
          </span>
          <span className="flex flex-col gap-3">
            <span className="text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">Markets</span>
            <span className="max-w-md text-pretty text-background/70">
              Every company in one list. Compare each issuer&apos;s token against the real share, star a watchlist, and open a quick view
              with 72 hours of gap history.
            </span>
          </span>
          <span className="rounded-2xl bg-background p-4 text-foreground">
            <Suspense fallback={<span aria-hidden className="shimmer block h-9 w-64 rounded-full" />}>
              <MarketLogos />
            </Suspense>
          </span>
        </Link>
        {FEATURES.map((feature) => (
          <FeatureCard key={feature.href} feature={feature} />
        ))}
      </div>
    </section>
  );
}

export function DataSources() {
  return (
    <section aria-labelledby="data-heading" className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
      <div className="panel grid gap-10 overflow-hidden p-6 sm:p-10 lg:grid-cols-[1fr_1.2fr]">
        <div id="data-heading">
          <SectionHeading
            eyebrow="Where the numbers come from"
            title="Nothing invented, nothing interpolated."
            body="If a source is missing or stale, the screen says so instead of guessing. Prices are recorded every minute and every gap links back to its inputs."
          />
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {SOURCES.map((source) => (
            <li key={source.name} className="flex flex-col gap-1 rounded-2xl bg-raised p-4 shadow-[inset_0_0_0_1px_var(--border)]">
              <span className="font-semibold tracking-tight">{source.name}</span>
              <span className="text-sm text-pretty text-muted-foreground">{source.role}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function FinalCta() {
  return (
    <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
      <div className="relative flex flex-col items-start gap-6 overflow-hidden rounded-[1.75rem] bg-foreground p-8 text-background sm:p-12 lg:flex-row lg:items-center lg:justify-between">
        <div aria-hidden className="hatch pointer-events-none absolute inset-0 opacity-10" />
        <div className="relative flex max-w-xl flex-col gap-3">
          <h2 className="text-3xl leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-4xl">See where every token really trades.</h2>
          <p className="text-background/70">Free, live, and no wallet needed to look around.</p>
        </div>
        <div className="relative flex flex-wrap gap-2">
          <Link
            href="/markets"
            className="group inline-flex h-12 items-center gap-2 rounded-full bg-background px-6 text-sm font-medium text-foreground outline-none transition-[background-color,transform] duration-150 hover:bg-background/90 focus-visible:ring-2 focus-visible:ring-background/60 active:scale-[0.97]"
          >
            Open Markets
            <ArrowRight aria-hidden className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
          <Link
            href="/opportunities"
            className="inline-flex h-12 items-center rounded-full px-6 text-sm font-medium text-background shadow-[inset_0_0_0_1px_rgb(255_255_255/0.25)] outline-none transition-colors hover:bg-background/10 focus-visible:ring-2 focus-visible:ring-background/60"
          >
            See tradable gaps
          </Link>
        </div>
      </div>
    </section>
  );
}
