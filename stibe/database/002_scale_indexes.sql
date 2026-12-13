-- 002_scale_indexes.sql
-- Scale indexes for 50+ concurrent users / 1,000+ leads/day + unified 3-method calling metadata

-- Leads & pipeline hot paths
CREATE INDEX IF NOT EXISTS leads_tenant_assigned_active
  ON leads (tenant_id, assigned_to) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS leads_tenant_source_created
  ON leads (tenant_id, source, created_at DESC) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS leads_tenant_converted
  ON leads (tenant_id, converted_at DESC) WHERE deleted_at IS NULL AND converted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS leads_tenant_priority_active
  ON leads (tenant_id, priority) WHERE deleted_at IS NULL;

-- Activities & reminders hot paths
CREATE INDEX IF NOT EXISTS activities_tenant_created
  ON activities (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS reminders_tenant_agent_status_due
  ON reminders (tenant_id, assigned_to, status, due_at);

-- Unified calling columns (Exotel cloud, Browser WebRTC, Android SIM)
ALTER TABLE exotel_call_logs
  ADD COLUMN IF NOT EXISTS call_method text DEFAULT 'exotel',
  ADD COLUMN IF NOT EXISTS recording_key text,
  ADD COLUMN IF NOT EXISTS transcript text,
  ADD COLUMN IF NOT EXISTS translated_text text;

ALTER TABLE mobile_call_logs
  ADD COLUMN IF NOT EXISTS lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS outcome text DEFAULT 'connected',
  ADD COLUMN IF NOT EXISTS recording_key text,
  ADD COLUMN IF NOT EXISTS recording_url text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS transcript text,
  ADD COLUMN IF NOT EXISTS translated_text text,
  ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();

CREATE INDEX IF NOT EXISTS calls_tenant_agent_started
  ON exotel_call_logs (tenant_id, agent_id, started_at DESC);

CREATE INDEX IF NOT EXISTS calls_tenant_outcome_started
  ON exotel_call_logs (tenant_id, outcome, started_at DESC);

CREATE INDEX IF NOT EXISTS calls_tenant_method_started
  ON exotel_call_logs (tenant_id, call_method, started_at DESC);

CREATE INDEX IF NOT EXISTS mobile_calls_tenant_agent_started
  ON mobile_call_logs (tenant_id, agent_id, started_at DESC);

CREATE INDEX IF NOT EXISTS agent_perf_tenant_agent_created
  ON agent_call_performance (tenant_id, agent_id, created_at DESC);

-- WhatsApp & work-activity & admissions hot paths
CREATE INDEX IF NOT EXISTS wam_tenant_dir_unread_created
  ON whatsapp_messages (tenant_id, direction, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS fee_adm_tenant_date
  ON fee_admission_records (tenant_id, admission_date DESC);

CREATE INDEX IF NOT EXISTS work_sess_tenant_open
  ON work_activity_sessions (tenant_id, ended_at, last_heartbeat_at DESC);
