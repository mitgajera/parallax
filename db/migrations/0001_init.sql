CREATE TABLE assets (
  rwa_id text PRIMARY KEY,
  name text NOT NULL,
  ticker text NOT NULL,
  asset_class text NOT NULL CHECK (asset_class IN ('stock', 'etf', 'commodity')),
  reference_symbol text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE asset_tokens (
  mint text PRIMARY KEY,
  rwa_id text NOT NULL REFERENCES assets (rwa_id) ON DELETE CASCADE,
  coin_id text NOT NULL,
  symbol text NOT NULL,
  issuer_id text,
  issuer_name text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX asset_tokens_rwa_id_idx ON asset_tokens (rwa_id);

CREATE TABLE reference_quotes (
  symbol text PRIMARY KEY,
  price double precision NOT NULL CHECK (price > 0),
  open double precision,
  previous_close double precision,
  observed_at timestamptz NOT NULL,
  source text NOT NULL,
  fetched_at timestamptz NOT NULL
);

CREATE TABLE snapshots (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  observed_at timestamptz NOT NULL,
  mint text NOT NULL REFERENCES asset_tokens (mint) ON DELETE CASCADE,
  rwa_id text NOT NULL,
  token_price_usd double precision NOT NULL CHECK (token_price_usd > 0),
  multiplier double precision,
  liquidity_usd double precision,
  stock_ref_price double precision,
  reference_symbol text,
  reference_price double precision,
  reference_observed_at timestamptz,
  reference_source text,
  session text NOT NULL CHECK (session IN ('pre', 'open', 'post', 'closed')),
  closed_reason text,
  gap_pct double precision,
  verdict text CHECK (verdict IN ('premium', 'drift')),
  drift_reason text
);

CREATE INDEX snapshots_mint_observed_idx ON snapshots (mint, observed_at DESC);
CREATE INDEX snapshots_rwa_observed_idx ON snapshots (rwa_id, observed_at DESC);
CREATE INDEX snapshots_observed_idx ON snapshots (observed_at DESC);

CREATE TABLE recorder_state (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
