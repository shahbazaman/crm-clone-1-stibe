-- 019_lead_address_and_notif_reads.sql
-- Add address column to leads (replacing school-only terminology) and partial index for unread notifications.

ALTER TABLE leads
  ADD COLUMN IF NOT EXISTS address text;

CREATE INDEX IF NOT EXISTS notifications_unread_idx
  ON notifications (tenant_id, user_id, created_at DESC)
  WHERE read_at IS NULL;
