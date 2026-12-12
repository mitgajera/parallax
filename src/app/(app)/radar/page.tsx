import type { Metadata } from "next";
import { Suspense } from "react";
import { PageKeysFoot, TopBar } from "@/components/app/top-bar";
import { RadarBody, RadarSkeleton } from "@/components/radar/radar-section";
import { pageMetadata } from "@/lib/share/metadata";
import "./radar.css";

export const metadata: Metadata = pageMetadata({
  title: "Liquidation Radar",
  description: "Which loans backed by tokenized stocks on Kamino get liquidated if Wall Street opens lower, read live from Solana.",
  path: "/radar",
});

export default function RadarPage() {
  return (
    <>
      <TopBar
        title="Liquidation Radar"
        info={
          <>
            <h4>A stress test of Kamino loans backed by tokenized stocks</h4>
            <p>
              Tokenized stocks are collateral for real loans on <b>Kamino</b>. When Wall Street reopens, one gap reprices all of them at once.
              Move the drop to see which loans break.
            </p>
            <p>
              A loan crosses the <b>liquidation line</b> when its borrow-factor adjusted debt, with accrued interest, reaches its
              collateral&apos;s liquidation threshold at Kamino oracle prices. Liquidators then repay part of it.
            </p>
            <p>
              The open scenario moves each token by its implied open, from its live gap to the real share, against Kamino&apos;s current price.
              Not financial advice.
            </p>
          </>
        }
      />
      <div className="rd">
        <Suspense fallback={<RadarSkeleton />}>
          <RadarBody />
        </Suspense>
      </div>
      <PageKeysFoot sources={["coingecko", "kamino", "solana"]} advice />
    </>
  );
}
