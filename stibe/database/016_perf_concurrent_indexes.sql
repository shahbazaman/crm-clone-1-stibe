-- no-tx
-- Migration 016: Non-blocking CONCURRENT search (pg_trgm) & keyset pagination indexes

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- requires-pg_trgm: Lead search columns
CREATE INDEX CONCURRENTLY IF NOT EXISTS leads_company_trgm_idx
  ON leads USING gin (company gin_trgm_ops) WHERE deleted_at IS NULL;

-- requires-pg_trgm
CREATE INDEX CONCURRENTLY IF NOT EXISTS leads_campaign_trgm_idx
  ON leads USING gin (campaign gin_trgm_ops) WHERE deleted_at IS NULL;

-- requires-pg_trgm
CREATE INDEX CONCURRENTLY IF NOT EXISTS leads_adset_trgm_idx
  ON leads USING gin (ad_set gin_trgm_ops) WHERE deleted_at IS NULL;

-- requires-pg_trgm
CREATE INDEX CONCURRENTLY IF NOT EXISTS leads_city_trgm_idx
  ON leads USING gin (city gin_trgm_ops) WHERE deleted_at IS NULL;

-- requires-pg_trgm
CREATE INDEX CONCURRENTLY IF NOT EXISTS leads_state_trgm_idx
  ON leads USING gin (state gin_trgm_ops) WHERE deleted_at IS NULL;

-- requires-pg_trgm
CREATE INDEX CONCURRENTLY IF NOT EXISTS leads_phone_digits_trgm_idx
  ON leads USING gin (regexp_replace(COALESCE(phone,''), '\D', '', 'g') gin_trgm_ops) WHERE deleted_at IS NULL;

-- requires-pg_trgm: WhatsApp messages search
CREATE INDEX CONCURRENTLY IF NOT EXISTS wam_number_trgm_idx
  ON whatsapp_messages USING gin (wa_number gin_trgm_ops);

-- requires-pg_trgm
CREATE INDEX CONCURRENTLY IF NOT EXISTS wam_body_trgm_idx
  ON whatsapp_messages USING gin (body gin_trgm_ops);

-- requires-pg_trgm: Contacts, reminders & fee admissions search
CREATE INDEX CONCURRENTLY IF NOT EXISTS contacts_search_trgm_idx
  ON contacts USING gin ((COALESCE(full_name,'') || ' ' || COALESCE(whatsapp,'') || ' ' || COALESCE(email,'')) gin_trgm_ops);

-- requires-pg_trgm
CREATE INDEX CONCURRENTLY IF NOT EXISTS reminders_title_trgm_idx
  ON reminders USING gin (title gin_trgm_ops);

-- requires-pg_trgm
CREATE INDEX CONCURRENTLY IF NOT EXISTS fee_adm_search_trgm_idx
  ON fee_admission_records USING gin ((COALESCE(student,'') || ' ' || COALESCE(lead_parent,'') || ' ' || COALESCE(mobile,'') || ' ' || COALESCE(email,'')) gin_trgm_ops);

-- Keyset pagination & hot join composite indexes (concurrent, non-blocking)
CREATE INDEX CONCURRENTLY IF NOT EXISTS leads_tenant_created_id_idx
  ON leads (tenant_id, created_at DESC, id DESC) WHERE deleted_at IS NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS calls_tenant_started_id_idx
  ON exotel_call_logs (tenant_id, started_at DESC, id DESC);

CREATE INDEX CONCURRENTLY IF NOT EXISTS calls_tenant_lead_started
  ON exotel_call_logs (tenant_id, lead_id, started_at DESC) WHERE lead_id IS NOT NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS calls_tenant_to_number
  ON exotel_call_logs (tenant_id, to_number);

CREATE INDEX CONCURRENTLY IF NOT EXISTS calls_tenant_from_number
  ON exotel_call_logs (tenant_id, from_number);

CREATE INDEX CONCURRENTLY IF NOT EXISTS wam_tenant_lead
  ON whatsapp_messages (tenant_id, lead_id) WHERE lead_id IS NOT NULL;
