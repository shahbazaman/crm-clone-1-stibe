-- Stibe platform schema (PostgreSQL 15+). Table names follow the production DB seen in Admin → Database.
-- Column definitions are inferred from the UI; extend via new numbered migration files.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now());

-- ===== platform / tenancy =====
CREATE TABLE IF NOT EXISTS tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text UNIQUE NOT NULL, company_name text NOT NULL,
  industry text, contact_name text, contact_email text, contact_phone text, account_type text DEFAULT 'individual',
  status text NOT NULL DEFAULT 'active', plan text DEFAULT 'premium', hosting text DEFAULT 'shared', notes text,
  max_users int DEFAULT 50, max_leads int, storage_gb int, monthly_amount numeric(12,2) DEFAULT 0,
  crm_url text, premium_v2 boolean DEFAULT false, billing_email text, gstin text, trial_ends_at timestamptz,
  created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS feature_definitions (key text PRIMARY KEY, label text NOT NULL, monthly_price numeric(10,2) DEFAULT 0, premium boolean DEFAULT false);
CREATE TABLE IF NOT EXISTS tenant_features (tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, feature_key text, enabled boolean DEFAULT true, PRIMARY KEY (tenant_id, feature_key));
CREATE TABLE IF NOT EXISTS platform_settings (key text PRIMARY KEY, value jsonb NOT NULL DEFAULT '{}', updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS tenant_settings (tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, key text, value jsonb NOT NULL DEFAULT '{}', updated_at timestamptz DEFAULT now(), PRIMARY KEY (tenant_id, key));
CREATE TABLE IF NOT EXISTS tenant_integrations (tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, provider text, config_enc text, updated_at timestamptz DEFAULT now(), PRIMARY KEY (tenant_id, provider));
CREATE TABLE IF NOT EXISTS tenant_exophones (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, number text NOT NULL, label text, is_default boolean DEFAULT false);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
  email text NOT NULL, password_hash text NOT NULL, full_name text NOT NULL, phone text,
  role text NOT NULL DEFAULT 'agent' CHECK (role IN ('admin','sub_admin','manager','agent','viewer','hr')),
  category text, is_active boolean DEFAULT true, lead_source_assignment jsonb DEFAULT '[]', schedule jsonb,
  last_login_at timestamptz, created_at timestamptz DEFAULT now(), UNIQUE (tenant_id, email));
CREATE TABLE IF NOT EXISTS user_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES users(id) ON DELETE CASCADE, ip text, user_agent text, created_at timestamptz DEFAULT now(), revoked_at timestamptz);
CREATE TABLE IF NOT EXISTS platform_admins (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL, password_hash text NOT NULL, full_name text, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS password_resets (token_hash text PRIMARY KEY, user_id uuid REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL, used_at timestamptz);

-- ===== CRM core =====
CREATE TABLE IF NOT EXISTS pipeline_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE,
  slug text NOT NULL, label text NOT NULL, color text DEFAULT '#71717a', position int NOT NULL DEFAULT 0,
  is_default boolean DEFAULT false, is_won boolean DEFAULT false, is_lost boolean DEFAULT false, UNIQUE (tenant_id, slug));
CREATE TABLE IF NOT EXISTS lead_sources (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, slug text NOT NULL, label text NOT NULL, UNIQUE (tenant_id, slug));
CREATE TABLE IF NOT EXISTS tags (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, name text NOT NULL, color text, UNIQUE (tenant_id, name));
CREATE TABLE IF NOT EXISTS custom_field_definitions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, key text NOT NULL, label text NOT NULL, show_in_list boolean DEFAULT false, UNIQUE (tenant_id, key));
CREATE TABLE IF NOT EXISTS campaign_category_definitions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, name text NOT NULL, UNIQUE (tenant_id, name));
CREATE TABLE IF NOT EXISTS campaign_categories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, campaign text NOT NULL, category_id uuid REFERENCES campaign_category_definitions(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS lead_category_definitions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, category text NOT NULL, sub_category text, description text, color text DEFAULT '#6366f1', created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS tenant_region_definitions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, key text NOT NULL, label text NOT NULL, UNIQUE (tenant_id, key));
CREATE TABLE IF NOT EXISTS campaign_region_rules (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, region_key text NOT NULL, match_type text DEFAULT 'phone_prefix', pattern text NOT NULL);

CREATE TABLE IF NOT EXISTS leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text, phone text, email text, company text, source text DEFAULT 'manual', stage text DEFAULT 'new_inquiry',
  assigned_to uuid REFERENCES users(id) ON DELETE SET NULL, priority text DEFAULT 'medium',
  campaign text, ad_set text, ad_name text, form_name text, region text, state text, city text, board text, class_grade text,
  qualification text, parent_name text, category text, sub_category text, score int DEFAULT 0, tags text[] DEFAULT '{}', custom_fields jsonb DEFAULT '{}',
  is_promotion_contact boolean DEFAULT false, routed_from text, external_id text, converted_at timestamptz,
  last_activity_at timestamptz, deleted_at timestamptz, deleted_by uuid, created_by uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS leads_tenant_stage ON leads (tenant_id, stage) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS leads_tenant_created ON leads (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS leads_phone ON leads (tenant_id, phone);
CREATE UNIQUE INDEX IF NOT EXISTS leads_ext ON leads (tenant_id, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id uuid REFERENCES leads(id) ON DELETE CASCADE, user_id uuid, type text NOT NULL, title text, body text, meta jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS activities_lead ON activities (lead_id, created_at DESC);
CREATE TABLE IF NOT EXISTS notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, lead_id uuid REFERENCES leads(id) ON DELETE CASCADE, user_id uuid, body text NOT NULL, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title text NOT NULL, description text, type text DEFAULT 'general', due_at timestamptz NOT NULL, status text DEFAULT 'pending',
  lead_id uuid REFERENCES leads(id) ON DELETE CASCADE, assigned_to uuid, created_by uuid, snoozed_until timestamptz, completed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS reminders_due ON reminders (tenant_id, status, due_at);
CREATE TABLE IF NOT EXISTS deals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, lead_id uuid REFERENCES leads(id) ON DELETE CASCADE, amount numeric(12,2) DEFAULT 0, status text DEFAULT 'open', closed_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, full_name text NOT NULL, whatsapp text, phone text, email text, company text, lead_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS file_attachments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, lead_id uuid, filename text, mime text, size bigint, storage_path text, uploaded_by uuid, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS email_templates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, name text, subject text, body text);
CREATE TABLE IF NOT EXISTS goals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, user_id uuid, metric text, target numeric, period text);

-- ===== calls (Exotel) =====
CREATE TABLE IF NOT EXISTS exotel_call_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, call_sid text, lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
  agent_id uuid, direction text, from_number text, to_number text, outcome text, duration_sec int DEFAULT 0, recording_url text, country_group text DEFAULT 'domestic', started_at timestamptz DEFAULT now(), raw jsonb,
  analysis_status text DEFAULT 'none', analysis jsonb, analyzed_at timestamptz,
  transcript_language text, translated_language text, transcript_turns jsonb,
  pipeline_stage text DEFAULT 'pending', last_stage text, retry_count int DEFAULT 0,
  next_retry_at timestamptz, retry_exhausted boolean DEFAULT false, pipeline_error text,
  summary_json jsonb, insights_json jsonb, performance_json jsonb, token_usage jsonb DEFAULT '{}'::jsonb,
  prompt_template_id uuid);
CREATE UNIQUE INDEX IF NOT EXISTS calls_sid ON exotel_call_logs (tenant_id, call_sid) WHERE call_sid IS NOT NULL;
CREATE INDEX IF NOT EXISTS calls_started ON exotel_call_logs (tenant_id, started_at DESC);
CREATE TABLE IF NOT EXISTS mobile_call_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, agent_id uuid, number text, direction text, duration_sec int, started_at timestamptz);
CREATE TABLE IF NOT EXISTS agent_call_performance (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, agent_id uuid, call_id uuid, score int, conversion_pct int, sentiment text, strengths jsonb, objections jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS agent_coaching_reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, agent_id uuid, period_from date, period_to date, report jsonb, created_at timestamptz DEFAULT now());

-- ===== WhatsApp =====
CREATE TABLE IF NOT EXISTS whatsapp_connections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, phone_number_id text, waba_id text, display_number text, access_token_enc text, verify_token text, status text DEFAULT 'disconnected', created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
  wa_number text NOT NULL, direction text NOT NULL, body text, media_url text, media_type text, wa_message_id text, status text DEFAULT 'sent', error text, category text DEFAULT 'sales', is_read boolean DEFAULT false, sent_by uuid, created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS wam_conv ON whatsapp_messages (tenant_id, wa_number, created_at DESC);
CREATE TABLE IF NOT EXISTS whatsapp_quick_replies (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, title text NOT NULL, body text NOT NULL);
CREATE TABLE IF NOT EXISTS wa_chat_pause (tenant_id uuid, wa_number text, paused_until timestamptz, PRIMARY KEY (tenant_id, wa_number));
CREATE TABLE IF NOT EXISTS whatsapp_flows (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, name text, trigger text, active boolean DEFAULT true);
CREATE TABLE IF NOT EXISTS whatsapp_flow_steps (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), flow_id uuid REFERENCES whatsapp_flows(id) ON DELETE CASCADE, position int, prompt text, field_key text);
CREATE TABLE IF NOT EXISTS whatsapp_flow_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, flow_id uuid, wa_number text, step int DEFAULT 0, answers jsonb DEFAULT '{}', completed boolean DEFAULT false);
CREATE TABLE IF NOT EXISTS whatsapp_campaigns (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, name text, template_name text, body text, status text DEFAULT 'draft', created_by uuid, scheduled_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS whatsapp_campaign_recipients (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid REFERENCES whatsapp_campaigns(id) ON DELETE CASCADE, tenant_id uuid, contact_id uuid, wa_number text, status text DEFAULT 'queued', error_code text, error_text text, wa_message_id text, updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS instagram_connections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, ig_account_id text NOT NULL, ig_username text, page_id text, access_token_enc text NOT NULL, verify_token text, status text DEFAULT 'connected', created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), UNIQUE (tenant_id, ig_account_id));
CREATE TABLE IF NOT EXISTS instagram_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, lead_id uuid REFERENCES leads(id) ON DELETE SET NULL, ig_user_id text NOT NULL, ig_username text, direction text NOT NULL, body text, media_url text, media_type text, ig_message_id text, status text DEFAULT 'sent', error text, category text DEFAULT 'sales', is_read boolean DEFAULT false, sent_by uuid, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS promotion_pending_deliveries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, recipient_id uuid, run_at timestamptz);

-- ===== payments (admissions register) =====
CREATE TABLE IF NOT EXISTS fee_admission_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, sl_no serial, lead_id uuid REFERENCES leads(id) ON DELETE SET NULL,
  admission_date date DEFAULT CURRENT_DATE, associate_id uuid, student text, lead_parent text, mobile text, email text, total numeric(12,2) DEFAULT 0, paid numeric(12,2) DEFAULT 0,
  state text, board text, class_grade text, mode text, plan text, fee_structure text, subject text, pay_mode text, schedule jsonb DEFAULT '[null,null,null,null,null]', notes text, extra jsonb DEFAULT '{}', created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS manual_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, admission_id uuid, amount numeric(12,2), mode text, paid_at timestamptz DEFAULT now());

-- ===== system =====
CREATE TABLE IF NOT EXISTS audit_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, user_id uuid, user_name text, action text NOT NULL, entity text, entity_id text, changed_fields jsonb, ip text, created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS audit_t ON audit_log (tenant_id, created_at DESC);
CREATE TABLE IF NOT EXISTS notifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, user_id uuid, title text, body text, link text, read_at timestamptz, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS work_activity_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, user_id uuid, started_at timestamptz DEFAULT now(), last_heartbeat_at timestamptz DEFAULT now(), state text DEFAULT 'active', ended_at timestamptz);
CREATE TABLE IF NOT EXISTS work_activity_segments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, user_id uuid, state text, started_at timestamptz, ended_at timestamptz, break_kind text, alert_1h_sent boolean DEFAULT false);
CREATE TABLE IF NOT EXISTS work_activity_daily (tenant_id uuid, user_id uuid, day date, active_sec int DEFAULT 0, idle_sec int DEFAULT 0, break_sec int DEFAULT 0, away_sec int DEFAULT 0, tab_switches int DEFAULT 0, PRIMARY KEY (tenant_id, user_id, day));
CREATE TABLE IF NOT EXISTS sync_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, kind text, status text, detail jsonb, created_at timestamptz DEFAULT now());

-- ===== integrations =====
CREATE TABLE IF NOT EXISTS meta_connections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, token_enc text, user_name text, status text DEFAULT 'connected', created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS page_connections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, page_id text, page_name text, page_token_enc text, is_active boolean DEFAULT true);
CREATE TABLE IF NOT EXISTS ad_account_connections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, ad_account_id text, name text, currency text, is_active boolean DEFAULT true);
CREATE TABLE IF NOT EXISTS agent_source_mappings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, user_id uuid, campaign text, ad_set text, form_name text);
CREATE TABLE IF NOT EXISTS capi_stage_mappings (tenant_id uuid, stage_slug text, event_name text, PRIMARY KEY (tenant_id, stage_slug));
CREATE TABLE IF NOT EXISTS capi_events_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, lead_id uuid, event_name text, status text, response jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS google_sheets_connections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, sheet_id text, tab text, mapping jsonb, last_sync_at timestamptz);
CREATE TABLE IF NOT EXISTS google_sheets_import_log (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, connection_id uuid, rows_imported int, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS google_calendar_connections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, user_id uuid, refresh_token_enc text, email text);
CREATE TABLE IF NOT EXISTS google_calendar_event_links (reminder_id uuid PRIMARY KEY, google_event_id text);
CREATE TABLE IF NOT EXISTS web_forms (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, name text, public_key text UNIQUE DEFAULT encode(gen_random_bytes(12),'hex'), field_map jsonb DEFAULT '{}', active boolean DEFAULT true);
CREATE TABLE IF NOT EXISTS web_form_submissions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), form_id uuid REFERENCES web_forms(id) ON DELETE CASCADE, tenant_id uuid, payload jsonb, lead_id uuid, created_at timestamptz DEFAULT now());

-- ===== ads (Meta) =====
CREATE TABLE IF NOT EXISTS ads_activity_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, user_id uuid, action text, entity text, entity_id text, detail jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS ads_create_drafts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, created_by uuid, payload jsonb, status text DEFAULT 'draft', review_note text, reviewed_by uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS ads_autopilot_rules (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, enabled boolean DEFAULT false, config jsonb DEFAULT '{}');
CREATE TABLE IF NOT EXISTS ads_autopilot_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, action text, detail jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS ads_nl_rule_runs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, rule_text text, parsed jsonb, dry_run boolean DEFAULT true, result jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS ads_ab_tests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, name text, ad_set_id text, status text DEFAULT 'running', winner text, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS ads_ab_variants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), test_id uuid REFERENCES ads_ab_tests(id) ON DELETE CASCADE, ad_id text, copy jsonb);
CREATE TABLE IF NOT EXISTS ads_scale_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, source_ad_id text, split jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS ads_account_governance (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, ad_account_id text, spend_limit numeric, role_permissions jsonb DEFAULT '{}');
CREATE TABLE IF NOT EXISTS ads_role_permissions (tenant_id uuid, role text, can_publish boolean DEFAULT false, can_pause boolean DEFAULT false, can_approve boolean DEFAULT false, PRIMARY KEY (tenant_id, role));
CREATE TABLE IF NOT EXISTS ads_holdout_experiments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, name text, treatment_cities text[], control_cities text[], status text DEFAULT 'draft', result jsonb);
CREATE TABLE IF NOT EXISTS ads_crm_seed_audiences (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, kind text, meta_audience_id text, size int, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS ads_category_benchmarks (category text PRIMARY KEY, cpr numeric, ctr numeric, sample int, refreshed_at timestamptz);
CREATE TABLE IF NOT EXISTS ads_offer_hooks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, hook text, category text);
CREATE TABLE IF NOT EXISTS ads_ugc_templates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, name text, body text);
CREATE TABLE IF NOT EXISTS ad_qualification_scripts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, name text, script text);
CREATE TABLE IF NOT EXISTS ads_hidden_entities (tenant_id uuid, entity_id text, PRIMARY KEY (tenant_id, entity_id));
CREATE TABLE IF NOT EXISTS ads_tenant_metric_snapshots (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, day date, metrics jsonb);
CREATE TABLE IF NOT EXISTS ads_cohort_snapshots (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), category text, day date, metrics jsonb);

-- ===== billing =====
CREATE TABLE IF NOT EXISTS crm_subscriptions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid UNIQUE REFERENCES tenants(id) ON DELETE CASCADE, status text DEFAULT 'ACTIVE', agent_seats int DEFAULT 0, razorpay_customer_id text, started_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS crm_billing_invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, number text UNIQUE, period_start date, period_end date, amount_inr numeric(12,2), gst_inr numeric(12,2) DEFAULT 0, status text DEFAULT 'PENDING', due_date date, paid_at timestamptz, gstin text, razorpay_link_id text, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS subscription_payments (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid REFERENCES crm_billing_invoices(id) ON DELETE CASCADE, amount_inr numeric(12,2), razorpay_payment_id text, method text, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS invoices (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid REFERENCES tenants(id) ON DELETE CASCADE, period text, amount numeric(12,2), status text DEFAULT 'pending', due_date date, paid_at timestamptz);
CREATE TABLE IF NOT EXISTS subscription_enquiries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company text, plan text, contact text, email text, team_size text, details text, status text DEFAULT 'new', created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS tenant_campaign_visibility (tenant_id uuid, campaign text, visible boolean DEFAULT true, PRIMARY KEY (tenant_id, campaign));
CREATE TABLE IF NOT EXISTS campaign_routing_rules (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, campaign text, target_tenant_id uuid, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS consumed_tokens (jti text PRIMARY KEY, expires_at timestamptz NOT NULL DEFAULT (now() + interval '5 minutes'));
CREATE TABLE IF NOT EXISTS tenant_usage_daily (tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, day date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Kolkata')::date), ai_calls int NOT NULL DEFAULT 0, ai_tokens int NOT NULL DEFAULT 0, stt_calls int NOT NULL DEFAULT 0, stt_seconds int NOT NULL DEFAULT 0, PRIMARY KEY (tenant_id, day));

-- default feature catalogue (configuration, not demo data)
INSERT INTO feature_definitions(key,label,premium) VALUES
('leads','Leads',true),('pipeline','Pipeline',true),('activities','Activities',true),('reminders','Reminders',true),('reports','Reports',true),('team','Team',true),
('notifications','Notifications',true),('global_search','Global search',true),('contacts','Contacts',true),('email_templates','Email templates',true),('file_attachments','File attachments',true),
('trash','Trash',true),('duplicate_mgmt','Duplicate management',true),('calendar','Calendar',true),('web_forms','Web forms',true),('csv_import','CSV import',true),('custom_fields','Custom fields',true),
('fb_lead_sync','Facebook lead sync',true),('whatsapp','WhatsApp',true),('instagram','Instagram',true),('forecasting','Forecasting',true),('lead_scoring','Lead scoring',true),('multi_pipeline','Multi pipeline',true),
('automation','Automation',true),('api_access','API access',true),('communication','Communication',true),('fee_payment','Fee payments',true),('google_sheets','Google Sheets',true),('google_calendar','Google Calendar',true),
('campaign_routing','Campaign routing',true),('ads_create','Post an Ad',true),('ads_pause','Pause ad',true)
ON CONFLICT DO NOTHING;
