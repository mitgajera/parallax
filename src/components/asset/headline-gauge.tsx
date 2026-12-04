import { ParallaxGauge } from "@/components/gauge/parallax-gauge";
import { formatNyTime } from "@/lib/format";
import type { AssetTokenView } from "@/lib/queries/asset";
import { verdictView } from "@/lib/verdict";
import { referenceSourceLabel } from "./asset-logic";

interface HeadlineGaugeProps {
  ticker: string;
  referenceSymbol: string | null;
  token: AssetTokenView | null;
  opensIn: string | null;
}

export function HeadlineGauge({ ticker, referenceSymbol, token, opensIn }: HeadlineGaugeProps) {
  const latest = token?.latest ?? null;

  return (
    <section aria-labelledby="gauge-heading" className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="gauge-heading" className="font-medium">
          Token vs real
        </h2>
        {token && latest && (
          <p className="text-xs text-muted-foreground">
            {token.issuerName} <span className="num">{token.symbol}</span>
            {latest.gapPct !== null ? ", the deepest token with a reference" : ", the deepest recorded token (no reference yet)"}
          </p>
        )}
      </div>

      {token && latest ? (
        <HeadlineBody ticker={ticker} referenceSymbol={referenceSymbol} latest={latest} opensIn={opensIn} />
      ) : (
        <div className="hatch flex min-h-48 flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-6 text-center">
          <p className="text-sm font-medium">Not recorded yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">No token for this asset has a snapshot so far. The recorder samples every asset within minutes.</p>
        </div>
      )}
    </section>
  );
}

function HeadlineBody({
  ticker,
  referenceSymbol,
  latest,
  opensIn,
}: {
  ticker: string;
  referenceSymbol: string | null;
  latest: NonNullable<AssetTokenView["latest"]>;
  opensIn: string | null;
}) {
  const verdict = verdictView(latest);
  return (
    <>
      <ParallaxGauge
        ticker={ticker}
        gapPct={latest.gapPct}
        tradable={verdict.tradable}
        tone={verdict.tone}
        label={verdict.label}
        detail={verdict.detail}
        opensIn={opensIn}
        readout={{
          tokenPriceUsd: latest.tokenPriceUsd,
          realPriceUsd: latest.referencePrice,
          refAt: latest.referenceObservedAt,
          session: latest.session,
        }}
      />
      <p className="border-t pt-3 text-xs text-muted-foreground">
        {latest.referenceObservedAt !== null ? (
          <>
            Reference {referenceSymbol ?? ticker} from {referenceSourceLabel(latest.referenceSource)} at{" "}
            <span className="num">{formatNyTime(latest.referenceObservedAt)}</span>.{" "}
          </>
        ) : (
          "No reference price recorded. "
        )}
        Token price recorded at <span className="num">{formatNyTime(latest.observedAt)}</span>. Data by{" "}
        <a
          href="https://www.coingecko.com/en/api"
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          CoinGecko
        </a>
        .
      </p>
    </>
  );
}
