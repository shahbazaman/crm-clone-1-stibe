-- 012_break_tracking.sql
-- Track explicit break_sec separately from away_sec and ensure 1-hour break alerts fire once per segment.

ALTER TABLE work_activity_daily
  ADD COLUMN IF NOT EXISTS break_sec int NOT NULL DEFAULT 0;

ALTER TABLE work_activity_segments
  ADD COLUMN IF NOT EXISTS alert_1h_sent boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS work_seg_open_break_idx
  ON work_activity_segments (tenant_id, user_id, started_at DESC)
  WHERE ended_at IS NULL AND state = 'on_break';

CREATE INDEX IF NOT EXISTS work_seg_tenant_started
  ON work_activity_segments (tenant_id, started_at DESC);
