-- 006_phone_uniq_last10.sql
-- Normalize per-tenant unique user phone index to last 10 digits (matches +9198... and 98...)

DROP INDEX IF EXISTS users_tenant_phone_uniq;

CREATE UNIQUE INDEX IF NOT EXISTS users_tenant_phone_uniq
  ON users (tenant_id, right(regexp_replace(phone, '\D', '', 'g'), 10))
  WHERE phone IS NOT NULL AND length(regexp_replace(phone, '\D', '', 'g')) >= 7;
