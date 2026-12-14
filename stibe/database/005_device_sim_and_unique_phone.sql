-- 005_device_sim_and_unique_phone.sql
-- Store optional SIM number on paired Android devices & enforce unique non-empty phone per tenant user

ALTER TABLE mobile_devices
  ADD COLUMN IF NOT EXISTS sim_number text;

CREATE UNIQUE INDEX IF NOT EXISTS users_tenant_phone_uniq
  ON users (tenant_id, regexp_replace(phone, '\D', '', 'g'))
  WHERE phone IS NOT NULL AND phone <> '';
