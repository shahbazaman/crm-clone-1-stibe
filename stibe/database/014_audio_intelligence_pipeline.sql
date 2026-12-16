-- 014_audio_intelligence_pipeline.sql
-- Production audio pipeline state machine, retry scheduling, structured Call-2 intelligence & token accounting.

ALTER TABLE exotel_call_logs
  ADD COLUMN IF NOT EXISTS pipeline_stage text DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS last_stage text,
  ADD COLUMN IF NOT EXISTS retry_count int DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_retry_at timestamptz,
  ADD COLUMN IF NOT EXISTS retry_exhausted boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS pipeline_error text,
  ADD COLUMN IF NOT EXISTS summary_json jsonb,
  ADD COLUMN IF NOT EXISTS insights_json jsonb,
  ADD COLUMN IF NOT EXISTS performance_json jsonb,
  ADD COLUMN IF NOT EXISTS token_usage jsonb DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS prompt_template_id uuid;

CREATE INDEX IF NOT EXISTS calls_retry_due_idx
  ON exotel_call_logs (next_retry_at)
  WHERE next_retry_at IS NOT NULL AND COALESCE(retry_exhausted, false) = false;
