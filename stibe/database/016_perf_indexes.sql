-- Migration 016: Search column trigram & composite performance indexes

DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm unavailable, skipping trigram search indexes';
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    -- Lead search & dynamic ILIKE columns
    CREATE INDEX IF NOT EXISTS leads_company_trgm_idx ON leads USING gin (company gin_trgm_ops) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS leads_campaign_trgm_idx ON leads USING gin (campaign gin_trgm_ops) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS leads_adset_trgm_idx ON leads USING gin (ad_set gin_trgm_ops) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS leads_city_trgm_idx ON leads USING gin (city gin_trgm_ops) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS leads_state_trgm_idx ON leads USING gin (state gin_trgm_ops) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS leads_category_trgm_idx ON leads USING gin (category gin_trgm_ops) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS leads_subcategory_trgm_idx ON leads USING gin (sub_category gin_trgm_ops) WHERE deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS leads_phone_digits_trgm_idx ON leads USING gin (regexp_replace(COALESCE(phone,''), '\D', '', 'g') gin_trgm_ops) WHERE deleted_at IS NULL;

    -- WhatsApp & Instagram message / conversation search
    CREATE INDEX IF NOT EXISTS wam_number_trgm_idx ON whatsapp_messages USING gin (wa_number gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS wam_body_trgm_idx ON whatsapp_messages USING gin (body gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS igm_userid_trgm_idx ON instagram_messages USING gin (ig_user_id gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS igm_username_trgm_idx ON instagram_messages USING gin (ig_username gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS igm_body_trgm_idx ON instagram_messages USING gin (body gin_trgm_ops);

    -- Contacts, reminders & admissions search
    CREATE INDEX IF NOT EXISTS contacts_search_trgm_idx ON contacts USING gin ((COALESCE(full_name,'') || ' ' || COALESCE(whatsapp,'') || ' ' || COALESCE(email,'')) gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS reminders_title_trgm_idx ON reminders USING gin (title gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS fee_adm_search_trgm_idx ON fee_admission_records USING gin ((COALESCE(student,'') || ' ' || COALESCE(lead_parent,'') || ' ' || COALESCE(mobile,'') || ' ' || COALESCE(email,'')) gin_trgm_ops);
  END IF;
END $$;

-- High-frequency lookup & join composite indexes
CREATE INDEX IF NOT EXISTS calls_tenant_lead_started ON exotel_call_logs (tenant_id, lead_id, started_at DESC) WHERE lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS calls_tenant_to_number ON exotel_call_logs (tenant_id, to_number);
CREATE INDEX IF NOT EXISTS calls_tenant_from_number ON exotel_call_logs (tenant_id, from_number);
CREATE INDEX IF NOT EXISTS wam_tenant_lead ON whatsapp_messages (tenant_id, lead_id) WHERE lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS igm_tenant_lead ON instagram_messages (tenant_id, lead_id) WHERE lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS wa_recip_campaign_status ON whatsapp_campaign_recipients (campaign_id, status);
