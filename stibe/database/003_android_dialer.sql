-- 003_android_dialer.sql
-- Android Click-to-Call (FCM push-to-dial), mobile device registry, call commands & call permissions

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS privileges jsonb DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS mobile_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name text NOT NULL,
  device_token_hash text NOT NULL UNIQUE,
  fcm_token text,
  fcm_token_updated_at timestamptz,
  dial_capable boolean NOT NULL DEFAULT false,
  revoked boolean NOT NULL DEFAULT false,
  last_seen_at timestamptz DEFAULT now(),
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mobile_devices_tenant_user
  ON mobile_devices (tenant_id, user_id) WHERE revoked = false;

CREATE TABLE IF NOT EXISTS call_commands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id uuid NOT NULL REFERENCES mobile_devices(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
  number text NOT NULL,
  contact_name text,
  note text,
  request_id text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  reason text,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '60 seconds'),
  sent_at timestamptz,
  delivered_at timestamptz,
  dialing_at timestamptz,
  push_message_id text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  UNIQUE (tenant_id, request_id)
);

CREATE INDEX IF NOT EXISTS call_commands_tenant_created
  ON call_commands (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS call_commands_device_status
  ON call_commands (device_id, status);

ALTER TABLE exotel_call_logs
  ADD COLUMN IF NOT EXISTS call_command_id uuid REFERENCES call_commands(id) ON DELETE SET NULL;

ALTER TABLE mobile_call_logs
  ADD COLUMN IF NOT EXISTS call_command_id uuid REFERENCES call_commands(id) ON DELETE SET NULL;
