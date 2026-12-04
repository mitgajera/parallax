import type { Asset, ReferenceQuote, ReferenceSource } from "@/lib/domain/types";
import type { Sql } from "./client";

export interface StoredReference extends ReferenceQuote {
  fetchedAt: number;
}

export interface SnapshotRow {
  observedAt: number;
  mint: string;
  rwaId: string;
  tokenPriceUsd: number;
  multiplier: number | null;
  liquidityUsd: number | null;
  stockRefPrice: number | null;
  referenceSymbol: string | null;
  referencePrice: number | null;
  referenceObservedAt: number | null;
  referenceSource: ReferenceSource | null;
  referenceOpen?: number | null;
  referencePreviousClose?: number | null;
  session: string;
  closedReason: string | null;
  gapPct: number | null;
  verdict: "premium" | "drift" | null;
  driftReason: string | null;
}

const toDate = (ms: number | null) => (ms === null ? null : new Date(ms));

export async function syncRegistry(db: Sql, assets: Asset[]): Promise<void> {
  if (assets.length === 0) return;
  await db.begin(async (tx) => {
    const assetRows = assets.map((asset) => ({
      rwa_id: asset.rwaId,
      name: asset.name,
      ticker: asset.ticker,
      asset_class: asset.assetClass,
      reference_symbol: asset.referenceSymbol,
    }));
    await tx`
      INSERT INTO assets ${tx(assetRows)}
      ON CONFLICT (rwa_id) DO UPDATE SET
        name = EXCLUDED.name,
        ticker = EXCLUDED.ticker,
        asset_class = EXCLUDED.asset_class,
        reference_symbol = EXCLUDED.reference_symbol,
        updated_at = now()`;

    const tokenRows = assets.flatMap((asset) =>
      asset.tokens.map((token) => ({
        mint: token.mint,
        rwa_id: asset.rwaId,
        coin_id: token.coinId,
        symbol: token.symbol,
        issuer_id: token.issuerId,
        issuer_name: token.issuerName,
      })),
    );
    if (tokenRows.length > 0) {
      await tx`
        INSERT INTO asset_tokens ${tx(tokenRows)}
        ON CONFLICT (mint) DO UPDATE SET
          rwa_id = EXCLUDED.rwa_id,
          coin_id = EXCLUDED.coin_id,
          symbol = EXCLUDED.symbol,
          issuer_id = EXCLUDED.issuer_id,
          issuer_name = EXCLUDED.issuer_name,
          updated_at = now()`;
    }
  });
}

export async function getReferences(db: Sql, symbols: string[]): Promise<Map<string, StoredReference>> {
  const result = new Map<string, StoredReference>();
  if (symbols.length === 0) return result;
  const rows = await db<
    {
      symbol: string;
      price: number;
      open: number | null;
      previous_close: number | null;
      observed_at: Date;
      source: ReferenceSource;
      fetched_at: Date;
    }[]
  >`SELECT symbol, price, open, previous_close, observed_at, source, fetched_at FROM reference_quotes WHERE symbol = ANY(${symbols})`;
  for (const row of rows) {
    result.set(row.symbol, {
      symbol: row.symbol,
      price: row.price,
      open: row.open,
      previousClose: row.previous_close,
      observedAt: row.observed_at.getTime(),
      source: row.source,
      fetchedAt: row.fetched_at.getTime(),
    });
  }
  return result;
}

export async function upsertReferences(db: Sql, quotes: StoredReference[]): Promise<void> {
  if (quotes.length === 0) return;
  const rows = quotes.map((quote) => ({
    symbol: quote.symbol,
    price: quote.price,
    open: quote.open,
    previous_close: quote.previousClose,
    observed_at: new Date(quote.observedAt),
    source: quote.source,
    fetched_at: new Date(quote.fetchedAt),
  }));
  await db`
    INSERT INTO reference_quotes ${db(rows)}
    ON CONFLICT (symbol) DO UPDATE SET
      price = EXCLUDED.price,
      open = EXCLUDED.open,
      previous_close = EXCLUDED.previous_close,
      observed_at = EXCLUDED.observed_at,
      source = EXCLUDED.source,
      fetched_at = EXCLUDED.fetched_at`;
}

export async function insertSnapshots(db: Sql, snapshots: SnapshotRow[]): Promise<number> {
  if (snapshots.length === 0) return 0;
  const rows = snapshots.map((row) => ({
    observed_at: new Date(row.observedAt),
    mint: row.mint,
    rwa_id: row.rwaId,
    token_price_usd: row.tokenPriceUsd,
    multiplier: row.multiplier,
    liquidity_usd: row.liquidityUsd,
    stock_ref_price: row.stockRefPrice,
    reference_symbol: row.referenceSymbol,
    reference_price: row.referencePrice,
    reference_observed_at: toDate(row.referenceObservedAt),
    reference_source: row.referenceSource,
    reference_open: row.referenceOpen ?? null,
    reference_previous_close: row.referencePreviousClose ?? null,
    session: row.session,
    closed_reason: row.closedReason,
    gap_pct: row.gapPct,
    verdict: row.verdict,
    drift_reason: row.driftReason,
  }));
  await db`INSERT INTO snapshots ${db(rows)}`;
  return rows.length;
}

export async function getState<T>(db: Sql, key: string): Promise<T | null> {
  const rows = await db<{ value: T }[]>`SELECT value FROM recorder_state WHERE key = ${key}`;
  return rows.length === 0 ? null : rows[0].value;
}

export async function setState(db: Sql, key: string, value: unknown): Promise<void> {
  await db`
    INSERT INTO recorder_state (key, value) VALUES (${key}, ${db.json(value as never)})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}

export async function acquireLease(db: Sql, name: string, holder: string, ttlMs: number, now: number): Promise<boolean> {
  const key = `lease:${name}`;
  const until = new Date(now + ttlMs).toISOString();
  const nowIso = new Date(now).toISOString();
  const rows = await db`
    INSERT INTO recorder_state (key, value) VALUES (${key}, ${db.json({ holder, until })})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
    WHERE (recorder_state.value->>'until')::timestamptz <= ${nowIso}::timestamptz
    RETURNING key`;
  return rows.length === 1;
}

export async function releaseLease(db: Sql, name: string, holder: string): Promise<void> {
  await db`DELETE FROM recorder_state WHERE key = ${`lease:${name}`} AND value->>'holder' = ${holder}`;
}
