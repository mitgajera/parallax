import { formatDuration } from "@/lib/format";
import type { AssetPageData } from "@/lib/queries/load-asset";
import { AssetActions } from "./asset-actions";
import { AssetHeader } from "./asset-header";
import { chooseHeadlineToken, lineupHighlights } from "./asset-logic";
import { GapHistory } from "./gap-history";
import { HeadlineGauge } from "./headline-gauge";
import { IssuerCard } from "./issuer-card";

export function AssetView({ data }: { data: AssetPageData }) {
  const { asset, tokens, history, session, now, trace } = data;
  const headline = chooseHeadlineToken(tokens);
  const { cheapestMint, deepestMint } = lineupHighlights(tokens);
  const opensIn = session && session.session !== "open" ? formatDuration(session.nextOpenAt - now) : null;

  return (
    <div className="flex flex-col gap-6">
      <AssetHeader asset={asset} session={session} now={now} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-8">
          <HeadlineGauge ticker={asset.ticker} referenceSymbol={asset.referenceSymbol} token={headline} opensIn={opensIn} trace={trace} />

          <section aria-labelledby="lineup-heading" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="lineup-heading" className="text-xl font-semibold tracking-[-0.03em]">
                Same stock, every issuer
              </h2>
              <p className="text-sm text-muted-foreground">
                {tokens.length} {tokens.length === 1 ? "tokenization" : "tokenizations"} on Solana
              </p>
            </div>
            {tokens.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {tokens.map((token) => (
                  <IssuerCard key={token.mint} token={token} cheapest={token.mint === cheapestMint} deepest={token.mint === deepestMint} />
                ))}
              </div>
            ) : (
              <p className="panel p-6 text-sm text-muted-foreground">No verified Solana tokens are registered for this asset.</p>
            )}
          </section>

          <GapHistory history={history} tokens={tokens} now={now} />
        </div>
        <AssetActions tokens={tokens} headlineMint={headline?.mint ?? null} opensIn={opensIn} />
      </div>
    </div>
  );
}
