import { RollingNumber } from "@/components/rolling-number";
import { ExternalLink } from "lucide-react";
import { connection } from "next/server";
import { RetryButton } from "@/components/board/retry-button";
import { GapGlyph } from "@/components/gap-glyph";
import { TokenLogo } from "@/components/token-logo";
import { imageForMint } from "@/lib/token-images";
import { formatAgo, formatCompactUsd, formatDuration, formatPct, formatUsd, shortMint } from "@/lib/format";
import { loadRadar, type RadarData } from "@/lib/queries/load-radar";
import { cn } from "@/lib/utils";
import { RadarCurve } from "./radar-curve";

const BLOCK = "rounded-2xl shimmer";

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="order-2 text-xs text-muted-foreground">{label}</dt>
      <dd className="num order-1 text-2xl font-medium tracking-tight sm:text-3xl">{value}</dd>
      {detail && <dd className="order-3 text-xs text-muted-foreground">{detail}</dd>}
    </div>
  );
}

function Scenario({ data }: { data: RadarData }) {
  const { scenario, equities, now } = data;
  if (equities.session === "open") {
    return (
      <div className="panel flex flex-col gap-1 p-6">
        <p className="font-medium">Wall Street is open</p>
        <p className="max-w-prose text-sm text-muted-foreground">
          Kamino&apos;s stock oracles follow the live market right now, so there is no opening gap to model. The Monday scenario returns at
          the close.
        </p>
      </div>
    );
  }
  const opensIn = formatDuration(equities.nextOpenAt - now);
  if (!scenario) {
    return (
      <div className="panel flex flex-col gap-1 p-6">
        <p className="font-medium">Next open in {opensIn}</p>
        <p className="max-w-prose text-sm text-muted-foreground">
          No fresh token prices for the collateral yet, so the open scenario is not shown. It appears once the recorder has a gap from the
          last 30 minutes.
        </p>
      </div>
    );
  }
  const hit = scenario.loans > 0;
  return (
    <div className={cn("panel flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8", hit && "ring-2 ring-premium/40")}>
      <div className="flex max-w-xl flex-col gap-1">
        <p className="text-sm text-muted-foreground">If the market opens in {opensIn} where each token trades right now</p>
        <p className="text-2xl font-semibold tracking-[-0.03em] text-balance">
          {hit ? (
            <>
              <span className="num text-premium"><RollingNumber value={formatCompactUsd(scenario.debtUsd)} /></span> of debt in{" "}
              <span className="num">{scenario.loans.toLocaleString("en-US")}</span> {scenario.loans === 1 ? "loan crosses" : "loans cross"} the
              liquidation line.
            </>
          ) : (
            "No loan crosses the liquidation line."
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          The opening move for each of {scenario.assetsWithMove} tokens is its implied open, from the live gap to the real share, against
          Kamino&apos;s current price. Stocks without a fresh gap are held flat.
        </p>
      </div>
      {hit && (
        <dl className="flex shrink-0 gap-6">
          <Stat label="Stock collateral exposed" value={formatCompactUsd(scenario.stockCollateralUsd)} />
        </dl>
      )}
    </div>
  );
}

function ExposureTable({ data }: { data: RadarData }) {
  return (
    <section aria-labelledby="exposure-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="exposure-heading" className="text-xl font-semibold tracking-[-0.03em]">
          Collateral on the line
        </h2>
        <p className="text-sm text-muted-foreground">Tokenized stocks posted as collateral in loans that carry debt.</p>
      </div>
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th scope="col" className="px-5 py-3 font-medium">
                Token
              </th>
              <th scope="col" className="px-5 py-3 text-right font-medium">
                Collateral
              </th>
              <th scope="col" className="px-5 py-3 text-right font-medium">
                Loans
              </th>
              <th scope="col" className="px-5 py-3 text-right font-medium">
                Kamino price
              </th>
              <th scope="col" className="px-5 py-3 text-right font-medium">
                Implied open move
              </th>
            </tr>
          </thead>
          <tbody>
            {data.exposure.map((row) => (
              <tr key={row.mint} className="border-b last:border-b-0">
                <td className="px-5 py-3">
                  <a href={`/asset/${encodeURIComponent(row.stock.rwaId)}`} className="flex items-center gap-3 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    <TokenLogo src={imageForMint(row.mint)} ticker={row.stock.ticker} />
                    <span className="flex flex-col">
                      <span className="font-medium">{row.name}</span>
                      <span className="text-xs text-muted-foreground">{row.stock.issuerName}</span>
                    </span>
                  </a>
                </td>
                <td className="num px-5 py-3 text-right"><RollingNumber value={formatCompactUsd(row.valueUsd)} /></td>
                <td className="num px-5 py-3 text-right">{row.loans.toLocaleString("en-US")}</td>
                <td className="num px-5 py-3 text-right">{row.oraclePriceUsd === null ? "n/a" : formatUsd(row.oraclePriceUsd)}</td>
                <td className="num px-5 py-3 text-right">
                  {row.impliedMovePct === null ? (
                    <span className="text-muted-foreground">n/a</span>
                  ) : (
                    <span className={cn("inline-flex items-center gap-1", row.impliedMovePct < 0 ? "text-premium" : "text-muted-foreground")}>
                      {Math.abs(row.impliedMovePct) >= 0.005 && <GapGlyph up={row.impliedMovePct > 0} />}
                      <RollingNumber value={formatPct(row.impliedMovePct)} />
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function NearestLoans({ data }: { data: RadarData }) {
  if (data.nearest.length === 0) return null;
  return (
    <section aria-labelledby="nearest-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="nearest-heading" className="text-xl font-semibold tracking-[-0.03em]">
          Closest to the line
        </h2>
        <p className="text-sm text-muted-foreground">Loans over $100 that need the smallest drop across their stock collateral to be liquidated.</p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2">
        {data.nearest.map((loan) => (
          <li key={loan.address} className="panel flex flex-col gap-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-col">
                <span className="text-xs text-muted-foreground">{loan.market}</span>
                <span className="truncate text-sm font-medium">{loan.collateral.slice(0, 4).join(", ")}{loan.collateral.length > 4 ? ` +${loan.collateral.length - 4}` : ""}</span>
              </div>
              <span className="num inline-flex h-7 shrink-0 items-center rounded-full bg-premium/10 px-2.5 text-sm font-medium text-premium">
                {loan.movePct >= 0 ? "At the line" : `${loan.movePct.toFixed(1)}%`}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="flex flex-col">
                <dt className="text-xs text-muted-foreground">Debt</dt>
                <dd className="num"><RollingNumber value={formatCompactUsd(loan.debtUsd)} /></dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-xs text-muted-foreground">Stock collateral</dt>
                <dd className="num"><RollingNumber value={formatCompactUsd(loan.stockCollateralUsd)} /></dd>
              </div>
            </dl>
            <a
              href={`https://solscan.io/account/${loan.address}`}
              target="_blank"
              rel="noopener noreferrer"
              className="num inline-flex w-fit items-center gap-1.5 rounded-md text-xs text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              {shortMint(loan.address)}
              <ExternalLink aria-hidden className="size-3" />
              <span className="sr-only">View this loan on Solscan</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}

export async function RadarBody() {
  await connection();
  const load = await loadRadar();

  if (load.status === "error") {
    return (
      <div role="alert" className="panel flex flex-col items-start gap-3 p-6 ring-1 ring-destructive/30">
        <p className="text-sm font-medium text-destructive">Couldn&apos;t read Kamino right now</p>
        <p className="max-w-prose text-sm text-muted-foreground">The Solana RPC or our database did not respond. This is usually brief.</p>
        <RetryButton />
      </div>
    );
  }

  const tenPct = load.curve[10];
  return (
    <div className="flex flex-col gap-10">
      <dl className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        <Stat label="Tokenized stock collateral" value={formatCompactUsd(load.stockCollateralUsd)} />
        <Stat label="Debt backed by it" value={formatCompactUsd(load.debtUsd)} />
        <Stat label="Loans" value={load.loans.toLocaleString("en-US")} detail={`${load.markets.length} Kamino markets`} />
        {tenPct && <Stat label="Past the line at a −10% open" value={formatCompactUsd(tenPct.debtUsd)} detail={`${tenPct.loans} loans`} />}
      </dl>
      <Scenario data={load} />
      <RadarCurve curve={load.curve} totalDebtUsd={load.debtUsd} />
      <div className="grid gap-10 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <ExposureTable data={load} />
        <NearestLoans data={load} />
      </div>
      <footer className="flex flex-col gap-2 text-xs text-muted-foreground">
        <p className="max-w-prose text-pretty">
          Read directly from Kamino&apos;s lending accounts on Solana {formatAgo(load.fetchedAt, load.now)}:{" "}
          {load.markets.map((market) => `${market.name} (${market.loans} loans)`).join(", ")}. A loan crosses the line when its
          borrow-factor adjusted debt reaches the liquidation threshold of its collateral at Kamino&apos;s oracle prices. Debt includes
          interest accrued since each loan&apos;s last update, and stock-denominated debt moves with its stock. Liquidators then repay part of the loan, not all of it. Not
          financial advice.
        </p>
        {load.failedMarkets.length > 0 && <p className="text-destructive">Could not read: {load.failedMarkets.join(", ")}.</p>}
      </footer>
    </div>
  );
}

export function RadarSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-10">
      <p className="sr-only" role="status">
        Reading Kamino loans
      </p>
      <div aria-hidden className="grid grid-cols-2 gap-6 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <span key={index} className={cn(BLOCK, "h-16")} />
        ))}
      </div>
      <span aria-hidden className={cn(BLOCK, "h-28 w-full")} />
      <span aria-hidden className={cn(BLOCK, "h-80 w-full")} />
    </div>
  );
}
