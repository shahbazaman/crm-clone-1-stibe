-- Enterprise automation, routing, flows, Google 2-way sync, scoring & feature gating

-- 1. Automated Lead Routing & Round-Robin state
ALTER TABLE agent_source_mappings
  ADD COLUMN IF NOT EXISTS source TEXT,
  ADD COLUMN IF NOT EXISTS priority INT NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_agent_source_map_tenant ON agent_source_mappings (tenant_id, is_active, priority);

CREATE TABLE IF NOT EXISTS routing_rr_state (
  tenant_id UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  last_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. WhatsApp Flow Builder & Media columns
ALTER TABLE whatsapp_flows
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE whatsapp_flow_steps
  ADD COLUMN IF NOT EXISTS step_type TEXT NOT NULL DEFAULT 'question',
  ADD COLUMN IF NOT EXISTS media_url TEXT,
  ADD COLUMN IF NOT EXISTS options JSONB NOT NULL DEFAULT '[]';

ALTER TABLE whatsapp_flow_sessions
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS idx_wa_flows_tenant ON whatsapp_flows (tenant_id, active);
CREATE INDEX IF NOT EXISTS idx_wa_flow_steps_flow ON whatsapp_flow_steps (flow_id, position);
CREATE INDEX IF NOT EXISTS idx_wa_flow_sess_lookup ON whatsapp_flow_sessions (tenant_id, wa_number, completed, updated_at DESC);

-- 3. Lead Scoring index & Google 2-way Sync enhancements
CREATE INDEX IF NOT EXISTS idx_leads_tenant_score ON leads (tenant_id, score DESC) WHERE deleted_at IS NULL;

ALTER TABLE google_calendar_connections
  ADD COLUMN IF NOT EXISTS calendar_id TEXT NOT NULL DEFAULT 'primary',
  ADD COLUMN IF NOT EXISTS sync_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMPTZ;

ALTER TABLE google_calendar_event_links
  ADD COLUMN IF NOT EXISTS tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS synced_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE google_sheets_connections
  ADD COLUMN IF NOT EXISTS auto_sync BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_pushed_at TIMESTAMPTZ;

-- 4. Feature flags catalogue additions (enabled by default for existing tenants if absent)
INSERT INTO feature_definitions (key, label, premium)
VALUES
  ('rag_knowledge', 'RAG Knowledge Base', true),
  ('ads_manager', 'Meta Ads Manager', true)
ON CONFLICT DO NOTHING;

INSERT INTO tenant_features (tenant_id, feature_key, enabled)
SELECT t.id, f.key, true
FROM tenants t
CROSS JOIN feature_definitions f
WHERE f.key IN ('rag_knowledge', 'ads_manager')
ON CONFLICT DO NOTHING;
