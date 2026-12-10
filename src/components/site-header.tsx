import { BellRing, BriefcaseBusiness, CalendarClock, Crosshair, Medal } from "lucide-react";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";
import { paletteIndex } from "@/lib/palette/search";
import { CommandPalette } from "./command-palette";
import { loadMarketSessions } from "@/lib/queries/session";
import { SessionBadge } from "./session-badge";
import { WalletButton } from "./wallet/wallet-button";

async function MarketBadges() {
  await connection();
  const sessions = await loadMarketSessions();
  if (!sessions) return <span className="text-xs text-muted-foreground">Market status unavailable</span>;
  return (
    <div className="flex flex-nowrap items-center gap-2">
      <SessionBadge market="US stocks" serverNow={sessions.now} {...sessions.equities} />
      <SessionBadge market="Gold" serverNow={sessions.now} className="hidden 2xl:inline-flex" {...sessions.commodities} />
    </div>
  );
}

const PALETTE_INDEX = paletteIndex(registry as Asset[]);

const MOBILE_NAV =
  "inline-flex size-9 items-center sm:size-10 justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

function BadgesSkeleton() {
  return <span aria-hidden className="h-7 w-56 animate-pulse rounded-full bg-muted" />;
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:gap-4 sm:px-6 md:gap-6">
        <Link
          href="/"
          className="font-display-wide rounded-sm text-lg font-semibold tracking-tight focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Parallax
        </Link>
        <nav aria-label="Primary" className="hidden text-sm whitespace-nowrap text-muted-foreground lg:flex lg:gap-5">
          <Link href="/" className="rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            Board
          </Link>
          <Link href="/opportunities" className="rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            Opportunities
          </Link>
          <Link href="/weekend" className="rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            Weekend Signal
          </Link>
          <Link href="/issuers" className="rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            Issuers
          </Link>
          <Link href="/holdings" className="rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            Holdings
          </Link>
          <Link href="/alerts" className="rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            Alerts
          </Link>
        </nav>
        <div className="flex lg:hidden">
          <Link href="/opportunities" aria-label="Opportunities" className={MOBILE_NAV}>
            <Crosshair aria-hidden className="size-4" />
          </Link>
          <Link href="/weekend" aria-label="Weekend Signal" className={MOBILE_NAV}>
            <CalendarClock aria-hidden className="size-4" />
          </Link>
          <Link href="/issuers" aria-label="Issuer Tracking Score" className={MOBILE_NAV}>
            <Medal aria-hidden className="size-4" />
          </Link>
          <Link href="/holdings" aria-label="Holdings" className={MOBILE_NAV}>
            <BriefcaseBusiness aria-hidden className="size-4" />
          </Link>
          <Link href="/alerts" aria-label="Alerts" className={MOBILE_NAV}>
            <BellRing aria-hidden className="size-4" />
          </Link>
        </div>
        <div className="ml-auto hidden xl:block">
          <Suspense fallback={<BadgesSkeleton />}>
            <MarketBadges />
          </Suspense>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2 xl:ml-0">
          <CommandPalette index={PALETTE_INDEX} />
          <WalletButton compact className="shrink-0" />
        </div>
      </div>
    </header>
  );
}
