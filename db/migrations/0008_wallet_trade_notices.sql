ALTER TABLE alert_chats
  ADD COLUMN verified_wallet text CHECK (verified_wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  ADD COLUMN wallet_verified_at timestamptz,
  ADD CONSTRAINT alert_chats_verified_wallet_state_check CHECK ((verified_wallet IS NULL) = (wallet_verified_at IS NULL) AND (verified_wallet IS NULL OR verified_wallet = wallet));

CREATE INDEX alert_chats_verified_wallet_idx ON alert_chats (verified_wallet) WHERE verified_wallet IS NOT NULL;

CREATE TABLE wallet_proofs (
  nonce_hash text PRIMARY KEY CHECK (nonce_hash ~ '^[0-9a-f]{64}$'),
  privy_user_id text NOT NULL CHECK (privy_user_id ~ '^did:privy:[A-Za-z0-9_-]{1,128}$'),
  chat_id bigint NOT NULL,
  wallet text NOT NULL CHECK (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 1024),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX wallet_proofs_user_idx ON wallet_proofs (privy_user_id);
CREATE INDEX wallet_proofs_expires_idx ON wallet_proofs (expires_at);

CREATE TABLE wallet_trade_notices (
  signature text NOT NULL CHECK (signature ~ '^[1-9A-HJ-NP-Za-km-z]{64,88}$'),
  chat_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (signature, chat_id)
);

CREATE INDEX wallet_trade_notices_created_idx ON wallet_trade_notices (created_at);

CREATE TABLE helius_webhook_sync (
  id smallint PRIMARY KEY CHECK (id = 1),
  dirty_version bigint NOT NULL DEFAULT 1,
  synced_version bigint NOT NULL DEFAULT 0,
  last_attempt_at timestamptz
);

INSERT INTO helius_webhook_sync (id) VALUES (1);

-- A wallet stays verified only while it is still the chat's linked wallet, whichever code path changes it.
CREATE FUNCTION alert_chats_keep_verified_wallet() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.verified_wallet IS NOT NULL AND NEW.wallet IS DISTINCT FROM NEW.verified_wallet THEN
    NEW.verified_wallet := NULL;
    NEW.wallet_verified_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER alert_chats_keep_verified_wallet BEFORE INSERT OR UPDATE ON alert_chats
  FOR EACH ROW EXECUTE FUNCTION alert_chats_keep_verified_wallet();

CREATE FUNCTION alert_chats_mark_wallets_dirty() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.verified_wallet IS NOT NULL)
    OR (TG_OP = 'DELETE' AND OLD.verified_wallet IS NOT NULL)
    OR (TG_OP = 'UPDATE' AND OLD.verified_wallet IS DISTINCT FROM NEW.verified_wallet) THEN
    UPDATE helius_webhook_sync SET dirty_version = dirty_version + 1 WHERE id = 1;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER alert_chats_mark_wallets_dirty AFTER INSERT OR UPDATE OR DELETE ON alert_chats
  FOR EACH ROW EXECUTE FUNCTION alert_chats_mark_wallets_dirty();
