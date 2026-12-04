CREATE TABLE opportunities (
  mint text PRIMARY KEY REFERENCES asset_tokens (mint) ON DELETE CASCADE,
  rwa_id text NOT NULL,
  computed_at timestamptz NOT NULL,
  snapshot_observed_at timestamptz NOT NULL,
  session text NOT NULL,
  side text NOT NULL CHECK (side IN ('buy_token', 'sell_token')),
  reference_symbol text NOT NULL,
  reference_price double precision NOT NULL CHECK (reference_price > 0),
  reference_observed_at timestamptz NOT NULL,
  token_mid_usd double precision NOT NULL CHECK (token_mid_usd > 0),
  gross_pct double precision NOT NULL,
  ladder jsonb NOT NULL,
  best_net_pct double precision,
  max_size_usd double precision,
  routers text[] NOT NULL DEFAULT '{}'
);

CREATE INDEX opportunities_computed_idx ON opportunities (computed_at DESC);
