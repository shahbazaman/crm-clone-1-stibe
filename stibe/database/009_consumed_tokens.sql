-- 009_consumed_tokens.sql
-- Shared durable replay protection for single-use impersonation exchange tokens
CREATE TABLE IF NOT EXISTS consumed_tokens (
  jti text PRIMARY KEY,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '5 minutes')
);

CREATE INDEX IF NOT EXISTS consumed_tokens_expires_idx
  ON consumed_tokens (expires_at);
