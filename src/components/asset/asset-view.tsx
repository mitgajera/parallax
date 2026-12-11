import type { AssetPageData } from "@/lib/queries/load-asset";
import { AssetActions } from "./asset-actions";
import { AssetHeader } from "./asset-header";
import { AssetHero } from "./asset-hero";
import { chooseHeadlineToken, isPreIpo } from "./asset-logic";
import { type ChartSeries, GapChart } from "./gap-chart";
import { bucketize, bucketSessions, openBands, rangeOptions } from "./history-logic";
import { IssuerTable } from "./issuer-table";

export function AssetView({ data }: { data: AssetPageData }) {
  const { asset, tokens, history, session, now } = data;
  const head = chooseHeadlineToken(tokens);
  const hasReference = tokens.some((token) => token.latest !== null && token.latest.gapPct !== null && token.latest.referencePrice !== null);
  const preIpo = isPreIpo(asset.rwaId);
  const series: ChartSeries[] = tokens
    .map((token) => ({
      mint: token.mint,
      issuerName: token.issuerName,
      latestGap: token.latest?.gapPct ?? null,
      pts: bucketize(
        history.filter((point) => point.mint === token.mint),
        now,
      ),
    }))
    .filter((item) => item.pts.length > 0);
  const openLabel = asset.assetClass === "commodity" ? "Market open" : "NYSE open";

  return (
    <div className="as">
      <AssetHeader asset={asset} tokenCount={tokens.length} />
      <div className="wrap">
        <AssetHero head={head} hasReference={hasReference} preIpo={preIpo} session={session} now={now} />
        <div className={series.length ? "mid" : "mid solo"}>
          {series.length > 0 && (
            <GapChart
              series={series}
              ranges={rangeOptions(history, now)}
              bands={openBands(history)}
              sessions={bucketSessions(history)}
              now={now}
              openLabel={openLabel}
            />
          )}
          <AssetActions tokens={tokens} head={head} hasReference={hasReference} preIpo={preIpo} session={session} now={now} />
        </div>
        <IssuerTable tokens={tokens} hasReference={hasReference} preIpo={preIpo} />
      </div>
    </div>
  );
}
