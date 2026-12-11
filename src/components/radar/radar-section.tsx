import { connection } from "next/server";
import registry from "@/data/registry.json";
import { Retry } from "@/components/opportunities/controls";
import type { Asset } from "@/lib/domain/types";
import { loadRadar } from "@/lib/queries/load-radar";
import { imageForAsset, imageForMint } from "@/lib/token-images";
import { type ChipMark, RadarView } from "./radar-view";

const BY_SYMBOL = new Map<string, Asset>();
for (const asset of registry as Asset[]) for (const token of asset.tokens) if (!BY_SYMBOL.has(token.symbol)) BY_SYMBOL.set(token.symbol, asset);

export async function RadarBody() {
  await connection();
  const load = await loadRadar();

  if (load.status === "error") {
    return (
      <section className="card scn" role="alert">
        <div>
          <h2>Couldn&apos;t read Kamino right now</h2>
          <p style={{ marginBottom: 14 }}>Usually brief. Try again in a minute.</p>
          <Retry />
        </div>
      </section>
    );
  }

  const data = load;
  const exposureImages: Record<string, string | null> = {};
  const chips: Record<string, ChipMark> = {};
  for (const entry of data.exposure) {
    const image = imageForMint(entry.mint) ?? imageForAsset(entry.stock.rwaId);
    exposureImages[entry.mint] = image;
    chips[entry.name] ??= { ticker: entry.stock.ticker, image };
  }
  for (const loan of data.nearest) {
    for (const name of loan.collateral) {
      if (chips[name]) continue;
      const asset = BY_SYMBOL.get(name);
      if (asset) chips[name] = { ticker: asset.ticker, image: imageForAsset(asset.rwaId) };
    }
  }

  return <RadarView data={data} exposureImages={exposureImages} chips={chips} />;
}

export function RadarSkeleton() {
  return (
    <div aria-busy="true">
      <p className="sr" role="status">
        Reading Kamino loans
      </p>
      <section className="kpis" aria-hidden>
        {Array.from({ length: 4 }, (_, index) => (
          <div className="kpi" key={index}>
            <span className="sk" style={{ height: 12, width: 110 }} />
            <span className="sk" style={{ height: 26, width: 90, marginTop: 6 }} />
            <span className="sk" style={{ height: 12, width: 130, marginTop: 6 }} />
          </div>
        ))}
      </section>
      <section className="card scn" aria-hidden>
        <div>
          <span className="sk" style={{ height: 14, width: 240 }} />
          <span className="sk" style={{ height: 30, width: "80%", marginTop: 10 }} />
        </div>
      </section>
      <section className="card stress" style={{ marginTop: 46, display: "block", padding: 20 }} aria-hidden>
        <span className="sk" style={{ height: 260 }} />
      </section>
    </div>
  );
}
