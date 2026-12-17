-- Migration 015: Lead Department Categories/Sub-categories + Instagram DM Inbox

ALTER TABLE leads ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS sub_category text;
CREATE INDEX IF NOT EXISTS leads_tenant_category ON leads (tenant_id, category, sub_category) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS lead_category_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  category text NOT NULL,
  sub_category text,
  description text,
  color text DEFAULT '#6366f1',
  created_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS lead_cat_def_uniq
  ON lead_category_definitions (tenant_id, lower(category), COALESCE(lower(sub_category), ''));

CREATE TABLE IF NOT EXISTS instagram_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  ig_account_id text NOT NULL,
  ig_username text,
  page_id text,
  access_token_enc text NOT NULL,
  verify_token text,
  status text DEFAULT 'connected',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (tenant_id, ig_account_id)
);
CREATE INDEX IF NOT EXISTS ig_conn_account ON instagram_connections (ig_account_id);

CREATE TABLE IF NOT EXISTS instagram_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
  ig_user_id text NOT NULL,
  ig_username text,
  direction text NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  body text,
  media_url text,
  media_type text,
  ig_message_id text,
  status text DEFAULT 'sent',
  error text,
  category text DEFAULT 'sales',
  is_read boolean DEFAULT false,
  sent_by uuid,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS igm_conv ON instagram_messages (tenant_id, ig_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS igm_unread ON instagram_messages (tenant_id, is_read) WHERE direction = 'inbound' AND is_read = false;

INSERT INTO feature_definitions(key, label, premium)
VALUES ('instagram', 'Instagram DM', true)
ON CONFLICT (key) DO NOTHING;
