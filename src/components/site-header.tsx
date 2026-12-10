import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";
import { paletteIndex } from "@/lib/palette/search";
import { loadMarketSessions } from "@/lib/queries/session";
import { CommandPalette } from "./command-palette";
import { NavLinks, NavPills } from "./nav-links";
import { ParallaxMark } from "./parallax-mark";
import { SessionBadge } from "./session-badge";
import { WalletButton } from "./wallet/wallet-button";

const PALETTE_INDEX = paletteIndex(registry as Asset[]);

async function MarketBadge() {
  await connection();
  const sessions = await loadMarketSessions();
  if (!sessions) return <span className="text-xs text-muted-foreground">Market status unavailable</span>;
  return <SessionBadge market="US stocks" serverNow={sessions.now} {...sessions.equities} />;
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 bg-background/85 backdrop-blur-md supports-[backdrop-filter]:bg-background/70">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:px-6 md:gap-6">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-md text-[17px] font-semibold tracking-[-0.03em] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ParallaxMark className="size-6" />
          <span className="hidden sm:inline">Parallax</span>
        </Link>
        <Suspense fallback={<NavPills pathname={null} />}>
          <NavLinks />
        </Suspense>
        <div className="ml-auto hidden 2xl:block">
          <Suspense fallback={<span aria-hidden className="block h-8 w-52 animate-pulse rounded-full bg-muted" />}>
            <MarketBadge />
          </Suspense>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 2xl:ml-0">
          <CommandPalette index={PALETTE_INDEX} />
          <WalletButton compact className="shrink-0" />
        </div>
      </div>
    </header>
  );
}
