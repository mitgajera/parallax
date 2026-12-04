import { formatDuration } from "@/lib/format";
import type { AssetPageData } from "@/lib/queries/load-asset";
import { AssetHeader } from "./asset-header";
import { chooseHeadlineToken, lineupHighlights } from "./asset-logic";
import { GapHistory } from "./gap-history";
import { HeadlineGauge } from "./headline-gauge";
import { IssuerCard } from "./issuer-card";

export function AssetView({ data }: { data: AssetPageData }) {
  const { asset, tokens, history, session, now } = data;
  const headline = chooseHeadlineToken(tokens);
  const { cheapestMint, deepestMint } = lineupHighlights(tokens);
  const opensIn = session && session.session !== "open" ? formatDuration(session.nextOpenAt - now) : null;

  return (
    <div className="flex flex-col gap-6">
      <AssetHeader asset={asset} session={session} now={now} />
      <HeadlineGauge ticker={asset.ticker} referenceSymbol={asset.referenceSymbol} token={headline} opensIn={opensIn} />

      <section aria-labelledby="lineup-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="lineup-heading" className="font-medium">
            Issuer lineup
          </h2>
          <p className="text-xs text-muted-foreground">
            {tokens.length} {tokens.length === 1 ? "tokenization" : "tokenizations"} on Solana
          </p>
        </div>
        {tokens.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tokens.map((token) => (
              <IssuerCard
                key={token.mint}
                token={token}
                ticker={asset.ticker}
                cheapest={token.mint === cheapestMint}
                deepest={token.mint === deepestMint}
                opensIn={opensIn}
              />
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed p-6 text-sm text-muted-foreground">No verified Solana tokens are registered for this asset.</p>
        )}
      </section>

      <GapHistory history={history} tokens={tokens} now={now} />
    </div>
  );
}
