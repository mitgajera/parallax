import { RollingNumber } from "@/components/rolling-number";
import { TokenLogo } from "@/components/token-logo";
import { imageForMint } from "@/lib/token-images";
import { ExternalLink } from "lucide-react";
import { GapReadout } from "@/components/board/gap-readout";
import { formatCompactUsd, formatUsd, shortMint } from "@/lib/format";
import type { AssetTokenView } from "@/lib/queries/asset";
import { cn } from "@/lib/utils";
import { verdictView } from "@/lib/verdict";
import { formatMultiplier } from "./asset-logic";
import { CopyMint } from "./copy-mint";

interface IssuerCardProps {
  token: AssetTokenView;
  cheapest: boolean;
  deepest: boolean;
}

function Highlight({ children }: { children: string }) {
  return (
    <span className="inline-flex h-6 items-center rounded-full bg-primary px-2.5 text-xs font-medium text-primary-foreground">
      {children}
    </span>
  );
}

export function IssuerCard({ token, cheapest, deepest }: IssuerCardProps) {
  const { latest } = token;
  const verdict = latest ? verdictView(latest) : null;
  const highlighted = cheapest || deepest;

  return (
    <article className={cn("panel flex min-w-0 flex-col gap-5 p-5", highlighted && "ring-[1.5px] ring-foreground/60")}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <TokenLogo src={imageForMint(token.mint)} ticker={token.symbol} size={32} />
          <div className="min-w-0">
            <h3 className="truncate font-medium">{token.issuerName}</h3>
            <p className="num truncate text-xs text-muted-foreground">{token.symbol}</p>
          </div>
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
          <GapReadout gapPct={latest.gapPct} view={verdict} size="lg" className="items-start" />
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">Token, per share</dt>
            <dd className="num text-right"><RollingNumber value={formatUsd(latest.tokenPriceUsd)} /></dd>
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
        <div className="hatch flex min-h-28 flex-col justify-center gap-1 rounded-xl px-4 py-6">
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
          className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          Solscan
          <ExternalLink aria-hidden className="size-3.5" />
          <span className="sr-only">: view {token.issuerName} mint (opens in a new tab)</span>
        </a>
      </footer>
    </article>
  );
}
