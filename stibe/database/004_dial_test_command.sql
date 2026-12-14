-- 004_dial_test_command.sql
-- Support non-dialable FCM test commands (is_test = true, nullable number)

ALTER TABLE call_commands
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

ALTER TABLE call_commands
  ALTER COLUMN number DROP NOT NULL;
