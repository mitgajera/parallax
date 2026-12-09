CREATE TABLE alerts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mint text NOT NULL REFERENCES asset_tokens (mint) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('discount', 'premium')),
  threshold_pct double precision NOT NULL CHECK (threshold_pct >= 0.1 AND threshold_pct <= 20),
  min_size_usd double precision NOT NULL DEFAULT 0 CHECK (min_size_usd >= 0 AND min_size_usd <= 50000),
  status text NOT NULL CHECK (status IN ('pending', 'active', 'stopped')),
  link_token_hash text UNIQUE,
  creator_hash text,
  chat_id bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  activated_at timestamptz,
  armed boolean NOT NULL DEFAULT true,
  last_fired_at timestamptz,
  CHECK (status = 'pending' OR chat_id IS NOT NULL),
  CHECK (status <> 'pending' OR (link_token_hash IS NOT NULL AND expires_at IS NOT NULL))
);

CREATE INDEX alerts_active_idx ON alerts (mint) WHERE status = 'active';
CREATE INDEX alerts_pending_idx ON alerts (creator_hash, expires_at) WHERE status = 'pending';
CREATE INDEX alerts_chat_idx ON alerts (chat_id) WHERE chat_id IS NOT NULL;

CREATE TABLE alert_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alert_id bigint NOT NULL REFERENCES alerts (id) ON DELETE CASCADE,
  fired_at timestamptz NOT NULL,
  gap_pct double precision NOT NULL,
  snapshot_observed_at timestamptz NOT NULL,
  delivered boolean NOT NULL,
  error text
);

CREATE INDEX alert_events_alert_idx ON alert_events (alert_id, fired_at DESC);
