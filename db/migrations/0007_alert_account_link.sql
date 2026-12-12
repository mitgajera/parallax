DELETE FROM alert_setups;

ALTER TABLE alert_setups DROP COLUMN manage_token_hash;
ALTER TABLE alert_setups
  ADD COLUMN privy_user_id text NOT NULL CHECK (privy_user_id ~ '^did:privy:[A-Za-z0-9_-]{1,128}$'),
  ADD COLUMN pending_chat_id bigint,
  ADD COLUMN pending_chat_name text CHECK (length(pending_chat_name) BETWEEN 1 AND 80),
  ADD COLUMN code_hash text CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  ADD COLUMN code_expires_at timestamptz,
  ADD COLUMN code_attempts smallint NOT NULL DEFAULT 0 CHECK (code_attempts >= 0),
  ADD CONSTRAINT alert_setups_pending_chat_check CHECK ((pending_chat_id IS NULL) = (code_hash IS NULL) AND (code_hash IS NULL) = (code_expires_at IS NULL));
CREATE UNIQUE INDEX alert_setups_privy_user_key ON alert_setups (privy_user_id);

ALTER TABLE alert_chats DROP COLUMN manage_token_hash;
ALTER TABLE alert_chats
  ADD COLUMN privy_user_id text CHECK (privy_user_id ~ '^did:privy:[A-Za-z0-9_-]{1,128}$'),
  ADD COLUMN chat_name text CHECK (length(chat_name) BETWEEN 1 AND 80);
CREATE UNIQUE INDEX alert_chats_privy_user_key ON alert_chats (privy_user_id) WHERE privy_user_id IS NOT NULL;
