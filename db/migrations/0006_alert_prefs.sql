CREATE TABLE alert_chats (
  chat_id bigint PRIMARY KEY,
  threshold_bps integer NOT NULL DEFAULT 100 CHECK (threshold_bps BETWEEN 10 AND 2000),
  direction text NOT NULL DEFAULT 'both' CHECK (direction IN ('discount', 'premium', 'both')),
  digest boolean NOT NULL DEFAULT false,
  weekend boolean NOT NULL DEFAULT false,
  wallet text CHECK (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  wallet_checked_at timestamptz,
  quiet_start smallint CHECK (quiet_start BETWEEN 0 AND 23),
  quiet_end smallint CHECK (quiet_end BETWEEN 0 AND 23),
  time_zone text NOT NULL DEFAULT 'America/New_York' CHECK (length(time_zone) BETWEEN 1 AND 64),
  manage_token_hash text UNIQUE CHECK (manage_token_hash ~ '^[0-9a-f]{64}$'),
  last_digest_open_at timestamptz,
  last_weekend_locked_at timestamptz,
  last_weekend_scored_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((quiet_start IS NULL) = (quiet_end IS NULL)),
  CHECK (quiet_start IS NULL OR quiet_start <> quiet_end),
  CHECK (wallet IS NOT NULL OR wallet_checked_at IS NULL)
);

CREATE INDEX alert_chats_wallet_idx ON alert_chats (wallet_checked_at NULLS FIRST) WHERE wallet IS NOT NULL;

CREATE TABLE alert_follows (
  chat_id bigint NOT NULL REFERENCES alert_chats (chat_id) ON DELETE CASCADE,
  rwa_id text NOT NULL REFERENCES assets (rwa_id) ON DELETE CASCADE,
  followed boolean NOT NULL DEFAULT false,
  held boolean NOT NULL DEFAULT false,
  armed boolean NOT NULL DEFAULT true,
  last_fired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, rwa_id),
  CHECK (followed OR held)
);

CREATE INDEX alert_follows_rwa_idx ON alert_follows (rwa_id);

CREATE TABLE alert_setups (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  link_token_hash text NOT NULL UNIQUE CHECK (link_token_hash ~ '^[0-9a-f]{64}$'),
  manage_token_hash text NOT NULL UNIQUE CHECK (manage_token_hash ~ '^[0-9a-f]{64}$'),
  creator_hash text NOT NULL,
  rwa_ids text[] NOT NULL CHECK (cardinality(rwa_ids) <= 25),
  wallet text CHECK (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  threshold_bps integer NOT NULL CHECK (threshold_bps BETWEEN 10 AND 2000),
  direction text NOT NULL CHECK (direction IN ('discount', 'premium', 'both')),
  digest boolean NOT NULL,
  weekend boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK (cardinality(rwa_ids) > 0 OR wallet IS NOT NULL)
);

CREATE INDEX alert_setups_creator_idx ON alert_setups (creator_hash, expires_at);
CREATE INDEX alert_setups_expires_idx ON alert_setups (expires_at);

ALTER TABLE alerts ADD COLUMN trade_size_usd integer CHECK (trade_size_usd BETWEEN 10 AND 50000);
