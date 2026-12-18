-- 018_audio_provider_pipeline.sql
-- Per-call/per-request AI/STT/Translation usage metering, provider/model telemetry, and language hints.

CREATE TABLE IF NOT EXISTS ai_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  call_id uuid REFERENCES exotel_call_logs(id) ON DELETE SET NULL,
  operation text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  audio_seconds int NOT NULL DEFAULT 0,
  input_tokens int NOT NULL DEFAULT 0,
  output_tokens int NOT NULL DEFAULT 0,
  cost_estimate_usd numeric(12,6) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'success',
  error_code text,
  duration_ms int NOT NULL DEFAULT 0,
  language_hint text,
  detected_language text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_usage_events_tenant_day_idx
  ON ai_usage_events (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ai_usage_events_provider_day_idx
  ON ai_usage_events (provider, created_at DESC);

CREATE INDEX IF NOT EXISTS ai_usage_events_call_idx
  ON ai_usage_events (call_id)
  WHERE call_id IS NOT NULL;

ALTER TABLE exotel_call_logs
  ADD COLUMN IF NOT EXISTS transcription_provider text,
  ADD COLUMN IF NOT EXISTS transcription_model text,
  ADD COLUMN IF NOT EXISTS translation_provider text,
  ADD COLUMN IF NOT EXISTS translation_model text,
  ADD COLUMN IF NOT EXISTS audio_format text,
  ADD COLUMN IF NOT EXISTS language_hint text,
  ADD COLUMN IF NOT EXISTS cost_estimate_usd numeric(12,6) DEFAULT 0;
