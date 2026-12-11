import { RollingNumber } from "@/components/rolling-number";
import { TokenLogo } from "@/components/token-logo";
import { imageForMint } from "@/lib/token-images";
import Link from "next/link";
import { connection } from "next/server";
import { RetryButton } from "@/components/board/retry-button";
import { formatCompactUsd } from "@/lib/format";
import { COST_PROBE_SIZE_USD, MIN_TRACKING_LIQUIDITY_USD, MIN_TRACKING_SAMPLES, type IssuerScore, type ScoredToken } from "@/lib/issuers/model";
import { loadIssuerTracking } from "@/lib/queries/load-issuers";
import { cn } from "@/lib/utils";

const BLOCK = "rounded-md shimmer";
const TH = "px-3 py-2 text-right font-medium whitespace-nowrap";
const TD = "px-3 py-2 text-right whitespace-nowrap";
const LINK = "rounded-sm font-medium hover:underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
const TOKENS_SHOWN = 15;

function gap(value: number | null): string {
  return value === null ? "n/a" : `${value.toFixed(2)}%`;
}

function bias(value: number | null): string {
  if (value === null) return "n/a";
  if (Math.abs(value) < 0.005) return "None";
  return `${Math.abs(value).toFixed(2)}% ${value < 0 ? "below" : "above"} real`;
}

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="num text-sm font-medium">{value}</dd>
      {detail && <dd className="text-xs text-muted-foreground">{detail}</dd>}
    </div>
  );
}

function ScoreMeter({ score }: { score: number }) {
  return (
    <div className="flex items-center gap-3">
      <span className="num num w-12 text-3xl font-medium tracking-tight">{score}</span>
      <div
        role="meter"
        aria-label="Tracking score"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={score}
        className="h-2 flex-1 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${score}%` }} />
      </div>
    </div>
  );
}

function statusLabel(token: ScoredToken): string {
  if (token.eligibility === "few_samples") return `Under ${MIN_TRACKING_SAMPLES} samples`;
  if (token.eligibility === "thin") return "Thin liquidity";
  return String(token.score);
}

function unrankedDetail(issuer: IssuerScore): string {
  const tokens = `${issuer.tokenCount} ${issuer.tokenCount === 1 ? "token" : "tokens"}`;
  const top = issuer.tokens[0];
  if (!top) return `${tokens} · no open-market samples this week`;
  return `${tokens} · ${issuer.samples.toLocaleString("en-US")} samples · most liquid ${top.symbol}: typical gap ${gap(top.medianAbsGapPct)} (${statusLabel(top).toLowerCase()})`;
}

function TokenTable({ issuer }: { issuer: IssuerScore }) {
  const shown = issuer.tokens.slice(0, TOKENS_SHOWN);
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="num w-full text-sm">
        <caption className="sr-only">{issuer.issuerName} tokens by liquidity</caption>
        <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className={cn(TH, "text-left")}>
              Token
            </th>
            <th scope="col" className={TH}>
              Typical gap
            </th>
            <th scope="col" className={TH}>
              90th pct gap
            </th>
            <th scope="col" className={TH}>
              Bias
            </th>
            <th scope="col" className={TH}>
              Liquidity
            </th>
            <th scope="col" className={TH}>
              Samples
            </th>
            <th scope="col" className={TH}>
              Score
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {shown.map((token) => (
            <tr key={token.mint} className={cn(token.eligibility !== "ranked" && "text-muted-foreground")}>
              <th scope="row" className="px-3 py-2 text-left font-normal whitespace-nowrap">
                <span className="inline-flex items-center gap-2">
                  <TokenLogo src={imageForMint(token.mint)} ticker={token.ticker} size={22} />
                  <Link href={`/asset/${encodeURIComponent(token.rwaId)}`} className={LINK}>
                    {token.ticker}
                  </Link>
                  <span className="text-xs text-muted-foreground">{token.symbol}</span>
                </span>
              </th>
              <td className={TD}>{gap(token.medianAbsGapPct)}</td>
              <td className={TD}>{gap(token.p90AbsGapPct)}</td>
              <td className={TD}>{bias(token.meanGapPct)}</td>
              <td className={TD}><RollingNumber value={formatCompactUsd(token.medianLiquidityUsd)} /></td>
              <td className={TD}>{token.samples.toLocaleString("en-US")}</td>
              <td className={TD}>{statusLabel(token)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {issuer.tokens.length > shown.length && (
        <p className="border-t px-3 py-2 text-xs text-muted-foreground">
          Showing the {shown.length} most liquid of {issuer.tokens.length} tokens.
        </p>
      )}
    </div>
  );
}

function IssuerCard({ issuer, rank }: { issuer: IssuerScore; rank: number }) {
  return (
    <li className="flex flex-col gap-4 panel p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="flex items-baseline gap-2 text-lg font-semibold">
          <span className="num text-sm text-muted-foreground">#{rank}</span>
          {issuer.issuerName}
        </h3>
        <span className="text-xs text-muted-foreground">
          {issuer.rankedCount} of {issuer.tokenCount} tokens scored · {issuer.samples.toLocaleString("en-US")} samples
        </span>
      </div>
      <ScoreMeter score={issuer.score!} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
        <Metric label="Typical gap" value={gap(issuer.medianAbsGapPct)} detail="Median token" />
        <Metric label="90th pct gap" value={gap(issuer.p90AbsGapPct)} detail="Median token" />
        <Metric label="Bias" value={bias(issuer.biasPct)} detail="Median token" />
        <Metric
          label="Head to head"
          value={issuer.headToHead.contests > 0 ? `Best on ${issuer.headToHead.wins} of ${issuer.headToHead.contests}` : "n/a"}
          detail={issuer.headToHead.contests > 0 ? "Stocks another issuer also lists" : "No shared stocks scored"}
        />
        <Metric
          label={`Round trip at $${COST_PROBE_SIZE_USD.toLocaleString("en-US")}`}
          value={gap(issuer.roundTripCostPct)}
          detail={issuer.costCoverage > 0 ? `${issuer.costCoverage} quoted` : "No recent quote"}
        />
        <Metric label="Liquidity" value={formatCompactUsd(issuer.liquidityUsd)} detail="Ranked tokens" />
      </dl>
      <details className="group">
        <summary className="cursor-pointer rounded-sm text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
          Token breakdown
        </summary>
        <div className="mt-3">
          <TokenTable issuer={issuer} />
        </div>
      </details>
    </li>
  );
}

export async function IssuersBody() {
  await connection();
  const load = await loadIssuerTracking();

  if (load.status === "error") {
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 px-4 py-6">
        <p className="text-sm font-medium text-destructive">Couldn&apos;t load the issuer scores</p>
        <p className="max-w-prose text-sm text-muted-foreground">The database did not respond. This is usually brief.</p>
        <RetryButton />
      </div>
    );
  }

  const ranked = load.issuers.filter((issuer) => issuer.score !== null);
  const unranked = load.issuers.filter((issuer) => issuer.score === null);

  if (ranked.length === 0) {
    return <p className="text-sm text-muted-foreground">Not enough open-market data yet to score any issuer. Scores appear after a trading session.</p>;
  }

  return (
    <div className="flex flex-col gap-8">
      <ol className="flex flex-col gap-4" aria-label="Issuers ranked by tracking score">
        {ranked.map((issuer, index) => (
          <IssuerCard key={issuer.issuerId ?? issuer.issuerName} issuer={issuer} rank={index + 1} />
        ))}
      </ol>
      {unranked.length > 0 && (
        <section aria-labelledby="unranked-heading" className="flex flex-col gap-2">
          <h2 id="unranked-heading" className="text-base font-semibold">
            Not ranked yet
          </h2>
          <p className="text-sm text-muted-foreground">
            These issuers have no token with at least {MIN_TRACKING_SAMPLES} open-market samples and {formatCompactUsd(MIN_TRACKING_LIQUIDITY_USD)} of
            liquidity this week.
          </p>
          <ul className="flex flex-col divide-y rounded-xl border">
            {unranked.map((issuer) => (
              <li key={issuer.issuerId ?? issuer.issuerName} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-sm">
                <span className="font-medium">{issuer.issuerName}</span>
                <span className="num text-xs text-muted-foreground">{unrankedDetail(issuer)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function IssuersSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <p className="sr-only" role="status">
        Loading issuer scores
      </p>
      {Array.from({ length: 3 }, (_, index) => (
        <span key={index} aria-hidden className={cn(BLOCK, "h-44 w-full")} />
      ))}
    </div>
  );
}
