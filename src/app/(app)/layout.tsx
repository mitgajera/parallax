import { Geist } from "next/font/google";
import { connection } from "next/server";
import { type ReactNode, Suspense } from "react";
import { AppShell } from "@/components/app/app-shell";
import { MarketCard } from "@/components/app/market-card";
import { PricedSync } from "@/components/app/page-keys";
import { LiveRefresh } from "@/components/board/live-refresh";
import registry from "@/data/registry.json";
import type { Asset } from "@/lib/domain/types";
import { paletteIndex } from "@/lib/palette/search";
import { loadPricedAt } from "@/lib/queries/priced";
import { loadMarketSessions } from "@/lib/queries/session";
import "./app.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"], display: "swap" });
const INDEX = paletteIndex(registry as Asset[]);

async function MarketSlot() {
  await connection();
  const [sessions, pricedAt] = await Promise.all([loadMarketSessions(), loadPricedAt()]);
  return (
    <>
      <PricedSync at={pricedAt} />
      <MarketCard equities={sessions?.equities ?? null} serverNow={sessions?.now ?? 0} />
    </>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`pp ${geist.variable}`}>
      <AppShell index={INDEX} market={<Suspense fallback={<div className="mkt" aria-hidden />}>{<MarketSlot />}</Suspense>}>
        {children}
      </AppShell>
      <Suspense fallback={null}>
        <LiveRefresh />
      </Suspense>
    </div>
  );
}
