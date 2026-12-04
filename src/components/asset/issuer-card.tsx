import { ExternalLink } from "lucide-react";
import { ParallaxGauge } from "@/components/gauge/parallax-gauge";
import { formatCompactUsd, formatUsd, shortMint } from "@/lib/format";
import type { AssetTokenView } from "@/lib/queries/asset";
import { cn } from "@/lib/utils";
import { verdictView } from "@/lib/verdict";
import { formatMultiplier } from "./asset-logic";
import { CopyMint } from "./copy-mint";
import { GapValue } from "./gap-value";

interface IssuerCardProps {
  token: AssetTokenView;
  ticker: string;
  cheapest: boolean;
  deepest: boolean;
  opensIn: string | null;
}

function Highlight({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-brass/50 px-2 py-0.5 text-xs font-medium text-brass">
      <span aria-hidden className="h-2.5 w-0.5 rounded-full bg-brass" />
      {children}
    </span>
  );
}

export function IssuerCard({ token, ticker, cheapest, deepest, opensIn }: IssuerCardProps) {
  const { latest } = token;
  const verdict = latest ? verdictView(latest) : null;
  const highlighted = cheapest || deepest;

  return (
    <article className={cn("flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4", highlighted && "border-brass/50")}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-medium">{token.issuerName}</h3>
          <p className="num truncate text-xs text-muted-foreground">{token.symbol}</p>
        </div>
        {highlighted && (
          <div className="flex flex-wrap gap-1.5">
            {cheapest && <Highlight>Cheapest</Highlight>}
            {deepest && <Highlight>Deepest</Highlight>}
          </div>
        )}
      </header>

      {latest && verdict ? (
        <>
          <ParallaxGauge
            size="sm"
            ticker={ticker}
            gapPct={latest.gapPct}
            tradable={verdict.tradable}
            tone={verdict.tone}
            label={verdict.label}
            detail={verdict.detail}
            opensIn={opensIn}
          />
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">Token price</dt>
            <dd className="num text-right">{formatUsd(latest.tokenPriceUsd)}</dd>
            <dt className="text-muted-foreground">Gap</dt>
            <dd className="text-right">
              <GapValue gapPct={latest.gapPct} verdict={verdict} />
            </dd>
            <dt className="text-muted-foreground">Liquidity</dt>
            <dd className="num text-right">{latest.liquidityUsd === null ? "Unknown" : formatCompactUsd(latest.liquidityUsd)}</dd>
            {latest.multiplier !== null && (
              <>
                <dt className="text-muted-foreground">Dividend multiplier</dt>
                <dd className="num text-right">{formatMultiplier(latest.multiplier)}</dd>
              </>
            )}
          </dl>
        </>
      ) : (
        <div className="hatch flex min-h-28 flex-col justify-center gap-1 rounded-lg border border-dashed px-4 py-6">
          <p className="text-sm font-medium">Not recorded yet</p>
          <p className="text-xs text-muted-foreground">The recorder has no snapshot for this token so far.</p>
        </div>
      )}

      <footer className="mt-auto flex items-center gap-1 border-t pt-2">
        <span className="num mr-auto truncate text-xs text-muted-foreground" title={token.mint}>
          {shortMint(token.mint)}
        </span>
        <CopyMint mint={token.mint} />
        <a
          href={`https://solscan.io/token/${encodeURIComponent(token.mint)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Solscan
          <ExternalLink aria-hidden className="size-3.5" />
          <span className="sr-only">: view {token.issuerName} mint (opens in a new tab)</span>
        </a>
      </footer>
    </article>
  );
}
