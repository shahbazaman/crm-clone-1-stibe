# Naume CRM — Automation, AI Self-Qualification, Copilot, Integrations & Scaling Plan

> **Status:** Recommendation Plan (awaiting user approval — **no code implemented yet** for sections A–H).  
> **Codebase verified on branch:** `feat/inbox-and-perf` (`stibe/` monorepo: `crm/api`, `crm/web`, `admin`, `database/`).  
> **Ground rules:** Original code only in Naume style; zero mock/demo data; Meta/WhatsApp 24h window, template, opt-out/DND & quiet-hours compliance; per-tenant AI caps, usage metering & KB/CRM-grounded answers only. Any behavior requiring live third-party credentials (WhatsApp Cloud API, Meta Lead Ads, Groq/OpenRouter/Gemini keys, outbound webhooks) is marked **untested live**.

---

## A. Instant Response & AI Self-Qualification (WhatsApp)

### What Exists Today
- **WhatsApp Flow tables & builder:** `whatsapp_flows`, `whatsapp_flow_steps` (`field_key`, `prompt`, `step_type`, `media_url`, `options`), and `whatsapp_flow_sessions` (`step`, `answers`, `completed`) already exist in [schema.sql](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/database/schema.sql#L97-L99) and [008_enterprise_features.sql](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/database/008_enterprise_features.sql#L19-L33), with UI in `WhatsAppFlowsPanel` ([SettingsExtras.tsx](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/web/src/components/SettingsExtras.tsx#L207-L260)).
- **Inbound webhook handler:** `POST /api/webhooks/whatsapp` in [webhooks.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/webhooks.js#L121-L169) steps through active `whatsapp_flows`, writes answers into `leads.custom_fields`, pauses via `wa_chat_pause`, or runs single-turn AI auto-reply grounded with `retrieveKnowledgeBase()`.
- **Routing & scoring:** `routeLeadToCounselor()` ([routing.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routing.js)) assigns leads on creation; `recomputeLeadScore()` ([scoring.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/scoring.js)) recalculates lead scores.

### Gaps & What to Add
1. **Database (`017_automations_self_qualify.sql`):**
   - `leads`: add `dnd_whatsapp boolean DEFAULT false`, `opt_out_at timestamptz`, `last_inbound_wa_at timestamptz`, `ai_qualified boolean DEFAULT false`, `ai_summary text`.
   - `tenant_settings` key `'wa_qualifier'`: `{ enabled: boolean, template_name: string, template_lang: string, trigger_sources: string[], working_hours: { tz, start_hhmm, end_hhmm, days: number[], after_hours_msg }, stop_keywords: string[], questions: [{ key, label, prompt }], handoff_message: string }`.
2. **Backend:**
   - **Outbound trigger hook inside `upsertLead()`** ([webhooks.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/webhooks.js)): when a new lead arrives from Meta Lead Ads (`facebook`) or `web_form` (with phone) and `wa_qualifier.enabled === true` and `!lead.dnd_whatsapp`:
     - Send an **approved WhatsApp utility/authentication/marketing template** (`sendTemplate()`) since no inbound 24h customer-service window exists yet. *(Outside the 24h session window, free-form text is blocked by Meta policy.)*
     - Open a `whatsapp_flow_sessions` record tied to the tenant's qualifier flow.
   - **Session & compliance guard in `POST /api/webhooks/whatsapp`:**
     - **Opt-out / DND detection:** check inbound text against `STOP`, `UNSUBSCRIBE`, `OPTOUT`, and configurable stop words -> set `leads.dnd_whatsapp = true, opt_out_at = now()`, pause `wa_chat_pause`, send brief confirmation, and block all future automated messages/broadcasts.
     - **Human takeover triggers:** keywords like `agent`, `human`, `counselor`, `call me`, `representative` immediately complete/pause automation (`wa_chat_pause` for 24h), run `ai()` summarize (or rule-based fallback if AI cap reached/offline), notify the assigned counselor (or managers if unassigned), and post `handoff_message`.
     - **Natural Q&A + Answer Extraction:** if the user asks a pricing/detail question mid-qualification instead of giving a direct answer, answer briefly from `retrieveKnowledgeBase()` (capped by tenant daily limit, never inventing prices) and re-prompt the current qualifying question; fallback cleanly to static step prompt if AI key is missing or quota is exceeded.
     - **Working-hours rule:** during quiet/off hours, send approved after-hours template/greeting and defer non-urgent notifications to start of working hours.
     - On completion of questions: store answers in `leads.custom_fields`, recalculate score (`recomputeLeadScore()`), generate a crisp 3-line lead summary (`leads.ai_summary`), and trigger `routeLeadToCounselor()` + notification.
3. **UI (`SettingsExtras.tsx` / `MessagingInbox.tsx`):**
   - Enable/disable toggle, approved Meta template selector, 3–5 question editor (`key`, `prompt`), stop/handoff word chips, and working-hours picker.
   - Show "Bot Active / Human Takeover" badge + "Resume Bot / Pause 24h" button in Inbox thread header.

- **Effort:** **M** (~4–5 days).
- **Risk:** Medium — Meta template rejections or 24h window violations if template names aren't verified; mitigated by enforcing `sendTemplate()` when `last_inbound_wa_at` is null or `> 24h`. **Untested live** until Meta WABA & approved templates are connected.
- **Running Cost Effect:** 1 template conversation fee + ~1–4 `fast`-tier AI calls (`~300–600 tokens`) per self-qualified lead (zero AI tokens spent if using static step prompts without mid-flow Q&A).

---

## B. No-Code Automations with Waits & Branches

### What Exists Today
- **Scheduler + BullMQ + Advisory locks:** [scheduler.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/scheduler.js) runs 60s ticks protected by `withAdvisoryLock()` and currently supports two global toggles (`inactive_nudge_enabled`, `auto_transcribe_calls`).

### Recommendation (Scope Adaptation)
Drop any heavy visual drag-and-drop canvas libraries in v1 (high UI maintenance, low reliability on mobile) and instead build a **clean structured rule builder** (Trigger -> Condition list -> Step list with Waits & If/Else Branches), matching Naume's existing `WhatsAppFlowsPanel` ergonomics while reusing `scheduler.js` + `withAdvisoryLock()` — zero new queue infrastructure needed.

### What to Add
1. **Database (`017_automations_self_qualify.sql`):**
   - `automation_workflows`: `(id, tenant_id, name, trigger_type, trigger_config jsonb, conditions jsonb, steps jsonb, stop_conditions jsonb, active boolean, max_runs_per_lead int DEFAULT 1, quiet_hours_respect boolean DEFAULT true, created_at)`.
   - `automation_runs`: `(id, tenant_id, workflow_id, lead_id, status ('running'|'completed'|'stopped'|'failed'), current_step int DEFAULT 0, next_run_at timestamptz, idempotency_key text UNIQUE, context jsonb, last_error text, updated_at)`.
   - `automation_run_logs`: `(id, run_id, tenant_id, step_index, action_type, status, detail jsonb, created_at)`.
2. **Engine (`src/automations.js` + 60s tick in `scheduler.js`):**
   - **Triggers:** `lead.created`, `stage.changed`, `wa.no_reply_hours`, `call.missed`, `payment.due`.
   - **Conditions:** `source`, `stage`, `score` (`>=` / `<=`), `tag`, `category`, `working_hours`.
   - **Steps:** `wait` (minutes/hours/days — advances `next_run_at`, snapped forward if `quiet_hours_respect` falls outside working hours), `branch` (evaluate lead condition at runtime -> `then_step` / `else_step`), `send_wa_template` (always checks `dnd_whatsapp`), `create_reminder`, `assign_lead` / `route_lead`, `notify_manager`, `add_tag`, `outbound_webhook` (only if tenant configured webhooks in section E).
   - **Safety guards:** per-tenant run rate cap (`e.g. 500 step executions/day` configurable), idempotency key `workflow_id:lead_id:trigger_event_id`, and **stop conditions** evaluated right before each step (auto-stop if lead replied, stage moved to won/lost, or `dnd_whatsapp = true`).
3. **API & UI:**
   - `/api/v1/crm/automations` CRUD + `GET /automations/:id/runs` inspection drawer.
   - Settings → Automations clean rule builder & run log viewer.

- **Effort:** **L** (~6–8 days).
- **Risk:** Medium-High if loops or duplicate triggers run twice -> mitigated cleanly via `idempotency_key UNIQUE`, `max_runs_per_lead`, and advisory-locked step claiming (`UPDATE automation_runs ... FOR UPDATE SKIP LOCKED`).
- **Running Cost Effect:** Minimal server CPU (1 lightweight indexed poll every 60s for `next_run_at <= now()`); WhatsApp template costs depend strictly on rule volume.

---

## C. Automated Follow-Ups & Call Reminders ("Next Lead to Call" Queue)

### What Exists Today
- `reminders` table + `scanDueReminders()` in `scheduler.js` + [reminders/page.tsx](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/web/src/app/(crm)/reminders/page.tsx) + stage change auto-creates 24h follow-ups in `leads.js` line 137.

### What to Add
1. **Follow-up sequences (Day 1, Day 3, Day 7):** Implemented as pre-seeded **Sequence templates** inside Section B (`automation_workflows` with steps `[wait 1d -> create call reminder / template, wait 2d -> reminder / template, wait 4d -> escalate to manager]`) and **auto-stop rules** checked before every step: stop immediately if `leads.last_activity_at` reflects a recent call (`exotel_call_logs`), inbound reply (`whatsapp_messages` / `instagram_messages`), or stage change!
2. **"Next Lead to Call" Queue (`GET /api/v1/crm/calls/next-queue`):**
   - Queries open leads (`!is_won && !is_lost && deleted_at IS NULL`) owned by the current counselor (or unassigned), prioritized by:
     1) Overdue callback reminders (`reminders.due_at <= now()`),
     2) Highest `leads.score DESC`,
     3) Longest untouched since last call attempt (`last_activity_at ASC`),
     excluding numbers inside `dialPolicy.minGapSeconds` or marked DND.
   - Compact **"Power Dial Queue / Next Call"** bar on `/calls` and `/leads` showing Next Lead card + one-click `CallButton` + `Skip` / `Log & Next`.

- **Effort:** **S-M** (~2–3 days once Section B exists; Queue endpoint + UI alone is **S** ~1.5 days).
- **Risk:** Low — strictly read-only prioritization over existing leads & `reminders`.
- **Running Cost Effect:** Zero extra AI or infra cost (single indexed SQL query).

---

## D. Sales Copilot Inside the Lead Drawer

### What Exists Today
- `LeadDetailsDrawer.tsx` already displays `activities`, `notes`, `calls` (with transcripts/coaching insights), and `tasks`, while `/rag.js` already retrieves tenant Knowledge Base chunks.

### What to Add
1. **Backend (`POST /api/v1/crm/leads/:id/copilot`):**
   - Tenant-isolated query loading lead fields, last 10 activities/notes, last 3 WhatsApp/IG messages, latest call summary, and top 3 Knowledge Base matches (`retrieveKnowledgeBase()`).
   - Single `fast`-tier JSON completion returning:
     - `next_best_action` (e.g., "Call regarding fee installment deadline; 2 missed attempts"),
     - `call_prep_brief` (3 concise bullet points + objection hint strictly citing KB facts/past notes),
     - `suggested_reply` (draft message tailored for WhatsApp/Instagram).
   - **Cache per lead (`cfgCache` / Redis for 15 minutes or until `last_activity_at` changes)** so re-opening the drawer does NOT re-bill AI tokens!
   - Enforces `checkAndNotifyAiCap()` & logs to `tenant_usage_daily`.
2. **UI (`LeadDetailsDrawer.tsx`):**
   - Collapsible "Naume Copilot" card at top of drawer (**manual "Generate Brief / Draft Reply" click** — avoids burning tokens automatically when browsing leads).
   - One-click **"Copy to WhatsApp Reply"** / **"Insert Note"** — counselor must review and explicitly click Send.

- **Effort:** **S** (~2 days).
- **Risk:** Low — human-in-the-loop review mandatory; strict system prompt forbidding unverified prices/promises outside KB/CRM context. **Untested live** without active LLM keys.
- **Running Cost Effect:** ~₹0.02–₹0.08 per copilot click on `fast` tier (`~800 input + 250 output tokens`), protected by 15-min caching + daily caps.

---

## E. Ideas Borrowed from `wacrm` (Individual Evaluation)

### E1. Scoped Public API Keys
- **Verdict: Worth adding (Phase 2).**
- **Design:** Table `tenant_api_keys(id, tenant_id, name, key_prefix, key_hash, scopes text[], rate_limit_per_min int DEFAULT 60, last_used_at, revoked_at, created_by)`. Show raw `naume_live_...` token ONCE on creation; verify via SHA-256 `timingSafeEqual` hash lookup in dedicated `apiKeyAuth()` middleware on `/api/public/v1/*` routes (`leads:read`, `leads:write`, `calls:read`). Separate `express-rate-limit` keyed by `key_id`, full audit logging on create/revoke.
- **Effort:** **S** (~1.5 days). **Risk:** Low with hashed secrets & strict tenant-ID scoping.

### E2. Signed Outbound Webhooks with SSRF Protection
- **Verdict: Worth adding alongside Automations (Phase 2).**
- **Design:** Table `tenant_webhooks(id, tenant_id, url, secret_enc, events text[], active, created_at)` + `webhook_deliveries(id, webhook_id, event, payload, status, attempts, next_retry_at, response_code, error)`. Sign body with `X-Naume-Signature: sha256=<HMAC>`.
- **Mandatory SSRF guard before every fetch:** resolve DNS with `dns.lookup()`, parse IPv4/IPv6 using Node `net.BlockList`, and reject `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16` (cloud metadata!), `::1`, `fc00::/7`, `fe80::/10`, non-HTTPS schemes (in prod), and disallow HTTP redirects (`redirect: "manual"`). Retry failures with exponential backoff (`1m, 5m, 30m, 2h`, max 4 attempts) in `scheduler.js`.
- **Effort:** **M** (~2–3 days). **Risk:** Medium without strict DNS-pinning / private-IP blocklist (`dns` TOCTOU mitigated by blocking redirects & connecting/checking resolved IP).

### E3. Delivery & Read Tracking on WhatsApp Broadcasts
- **Verdict: Mostly ALREADY IMPLEMENTED — tiny polish left.**
- Checking the code: [webhooks.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/webhooks.js#L126) ALREADY updates `whatsapp_campaign_recipients` (`status`, `error_code`, `error_text`) from `v.statuses`, and [promotions.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/promotions.js#L3-L6) already aggregates `delivered`, `read`, `failed`.
- **Small addition (S, ~0.5 day):** Add timestamp columns `delivered_at`, `read_at` to `whatsapp_campaign_recipients`, export CSV of recipient delivery status per campaign, and exclude DND leads from campaign sends.

### E4. Read-Only MCP Server for Tenant AI Assistants
- **Verdict: DROP / DEFER for now.**
- **Why:**
  1. Our target India telecalling/admissions teams already have **Naume Bot** (Hybrid Live SQL + pgvector KB RAG right inside `Shell.tsx`) plus **Web Forms** and **REST API keys (E1)**. Very few SMB sales teams configure external desktop MCP clients (Claude Desktop/Cursor) with OAuth/bearer tokens to query CRM leads.
  2. Exposing an external MCP endpoint introduces non-trivial security & data-exfiltration risk (prompt injection inside lead notes/messages tricking an external MCP client into exfiltrating PII, token leakage, extra auth/scope validation surface) for negligible current demand.
  3. Revisit ONLY after E1 (Scoped Public API Keys) is battle-tested and multiple enterprise tenants explicitly ask for read-only MCP access; at that time, wrap read-only `/api/public/v1` endpoints behind OAuth/scoped keys + strict `LIMIT 25` projections without PII fields like password hashes or recordings.

---

## F. Scaling Playbook (Architecture Triggers & What NOT to Add Yet)

Our current deployment target is **Monolith API (Express) + 2 Next.js Web Apps + Single Managed Postgres (Neon / VPS Postgres) + Object Storage (Neon/R2) + Optional Redis**.

| Scaling Step | Measurable Trigger (Measure for 3+ Days) | Concrete Action |
|---|---|---|
| **1. DB Indexes & Query Tuning** | Slow query log `> 150ms` or `idx_scan / seq_scan` low on filtered tables | Run `EXPLAIN (ANALYZE, BUFFERS)`, add targeted partial/GIN indexes (done in `016_perf_indexes.sql`). |
| **2. In-Process Cache + Compression** | Repeated `/settings/*`, `/me`, `/stages` queries `> 20%` of DB QPS | Already active (`cfgCache` 30s–120s LRU in `util.js`, 5s auth burst cache in `auth.js`, gzip compression). |
| **3. PgBouncer / Transaction Pooling** | Active DB connections `> 60%` of `max_connections` or connection wait errors | Switch `DATABASE_URL` to Neon `-pooler` endpoint (or PgBouncer sidecar) for API; keep direct unpooled URL solely for `migrate.js` & `withAdvisoryLock()`. |
| **4. Dedicated Redis (`REDIS_URL`)** | Multi-instance API (`> 1` container/dyno) OR in-memory rate limits/caches diverging across workers | Provision managed Redis (Upstash / self-hosted container) to share `cacheWrap`, `auth` invalidation, and BullMQ queues (`wa-broadcasts`, `audio-intelligence`). |
| **5. Storage / Recording Lifecycle & CDN** | Call recording storage `> 50 GB` or high egress charges | Activate opt-in 90-day retention purge in `settings/retention` (already built), put Cloudflare R2 custom domain + cache headers for media downloads. |
| **6. Separate Dedicated Worker Process** | API event-loop lag `> 100ms` or HTTP p95 `> 600ms` during heavy `ffmpeg` / STT / bulk broadcasts | Extract `src/worker.js` to its own container/Render Background Worker consuming BullMQ jobs so audio DSP/Whisper never starves HTTP requests. |
| **7. Postgres Read Replica** | DB CPU sustained `> 70%` AND `> 65%` of load is `/reports/*` & `/dashboards/*` analytics | Route `/reports/*`, `/dashboards/*`, and `/forecast` SQL queries to `READ_REPLICA_POOL` while OLTP writes stay on primary. |
| **8. Service Split (Only Last Resort)** | Team size `> 10` engineers OR independent deploy/compliance isolation needed for Telephony/STT | Extract Audio/AI Transcription pipeline into a standalone microservice; keep core CRM + Auth unified. |

### What We Deliberately Do NOT Add Yet (and Why)
- **No Kubernetes / Microservices / Kafka / Separate Vector DB (Pinecone/Qdrant):** Adding distributed choreography for <100 tenants creates 5x ops overhead, network hops, and failure modes when Postgres + `pgvector` + single Node API comfortably handles thousands of concurrent agents at <$30–$50/mo.
- **No WebSocket Server (`socket.io`):** Polling every 15s (paused when tab is hidden) handles inbox & notifications cleanly across serverless/Render/Vercel rewrites without sticky sessions or idle connection memory drain.

---

## G. Free & Low-Cost Tiers for Staging & Production Tooling

*(Verified against vendor pricing/terms via web search — Dec 2026 terms summarized below; always re-confirm before putting customer PII on any host.)*

| Need | Recommended Tool | Free Tier Allowances | Commercial Use Allowed? | Region / Limits / Gotchas |
|---|---|---|---|---|
| **Error Tracking** | **Sentry (Developer)** | 5,000 errors/mo, 5M spans, 50 replays, 1 user | **Yes** | Hard drop past cap (no surprise overage bill); strip PII (`phone`, `email`, JWTs) via `beforeSend` before sending! |
| **Uptime Monitoring** | **Better Stack (Free)** | 10 monitors, 3-min check intervals, 1 public status page | **Yes** | Monitor `/health` on API + login pages; commercial teams may later want `$24/mo` for 30s checks. |
| **Log Search / Metrics** | **Grafana Cloud Free** *(or **Axiom Personal**)* | Grafana: 50 GB logs + 50 GB traces, 14d retention, 3 users. Axiom: 500 GB ingest/mo, 25 GB storage, 30d retention | **Yes** | Grafana drops past cap (zero bill); check data residency (US/EU regions) and avoid logging raw lead PII/audio transcripts. |
| **Transactional Email** | **Resend (Free)** | 3,000 emails/mo (`100/day` hard cap), 3 verified domains | **Yes** | Daily reset 00:00 UTC; returns `429` above `100/day` (sufficient for password resets & alerts early on; upgrade `$20/mo` Pro before high email volume). |
| **CI / CD** | **GitHub Actions** | Unlimited minutes on public repos; **2,000 Linux mins/mo + 500 MB artifacts** on private repos | **Yes** | Already running CI tests + Docker build; cache `node_modules` to stay well inside 2,000 mins/mo. |
| **Secrets Management** | **Infisical** *(Cloud Free or MIT Self-Hosted)* | Cloud Free: 5 identities (users + machines), 3 envs | Cloud Free is for **personal/small**; **MIT Self-Hosted** allowed commercially | Machine identities count toward the 5-identity cap on Cloud; GitHub Environments + Render/Vercel encrypted env vars suffice until managing multi-VPS deployments. |
| **Staging Hosting** | **Neon Free + Render Free + Vercel** | Neon: 100 CU-hrs/mo, 1 GB storage (scales to 0 after 5 min). Render Free: 750 hrs (sleeps 15 min; **DB expires in 30d**). Vercel Hobby: **Non-commercial only!** | Neon: **Yes** (prototypes/small apps). Render Free: **Not for production.** Vercel Hobby: **Strictly NO commercial use.** | **Never** put live paying-customer PII on Render Free or Vercel Hobby! Use Neon branching (`dev`/`staging` branch) + Render Free solely with synthetic test data; move commercial web to **AWS Amplify / Coolify VPS** and API/DB to paid Render/Neon/VPS. |
| **Product Analytics** | **PostHog** *(or internal `audit_log`)* | First-party lightweight events already inside Postgres (`audit_log`, `work_activity_daily`); PostHog has 1M events/mo free | **Yes** | Avoid leaking customer PII into third-party analytics trackers without tenant consent. |

---

## H. AI Gateway Evaluation (In-Code Router vs Experiential / LiteLLM vs Managed Gateway)

### Comparison Matrix

| Criterion | Option 1: In-Code Router (`ai.js` — Current + Hardened) | Option 2: Self-Hosted Open-Source Gateway (Experiential / LiteLLM) | Option 3: Managed Gateway (OpenRouter / Cloudflare AI Gateway) |
|---|---|---|---|
| **How it works** | Express `ai.js` chooses Gemini / Groq / OpenRouter / OpenAI directly with encrypted DB keys & Postgres `tenant_usage_daily` caps. | Separate Python/Rust proxy container + database in front of BYOK keys (Experiential adds traffic eval/LoRA fine-tuning; LiteLLM adds virtual keys & spend budgets). | Hosted SaaS router (`OpenRouter` charges 5.5% credit fee on top-ups; already supported as upstream inside `ai.js`). |
| **Extra Infrastructure Cost** | **\$0/mo** (runs inside existing API process). | **~\$10–\$30+/mo** extra RAM/VPS + separate service & DB to monitor (`Experiential`/`LiteLLM` do NOT give free models). | \$0 infra cost; OpenRouter takes **5.5%** credit fee (BYOK fee applies in some tiers). |
| **Security & Tenant Isolation** | Tenant BYOK keys stay AES-256-GCM encrypted in `tenant_integrations`; one auth boundary. | New internal network boundary + second key/config store to secure & sync per tenant. | Prompts traverse external gateway proxy before hitting model provider (extra third-party hop). |
| **Lock-in & Maintenance** | **Zero** — ~150 lines of readable Node.js `fetch`, full control of model tiers (`fast` vs `standard`) & fallback. | High ops overhead (Python upgrades, proxy crashes break all AI/STT across CRM, custom Experiential pipeline unused by SMB CRM). | Low if using OpenAI-compatible SDK, optional anytime as *one* upstream inside Option 1. |

### Verdict: **Choose Option 1 (Small In-Code Router in `ai.js`)**
Experiential is useful for AI-native agent startups running heavy agent simulations and training proprietary LoRA weights, **not** an early-stage multi-tenant SMB CRM where we only need classification, 3-line call summaries, WhatsApp/Copilot replies, and Whisper transcription. Option 1 gives us:
- Zero extra servers/latency,
- Exact Postgres `tenant_usage_daily` soft/hard caps + BYOK override already implemented in [ai.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/integrations/ai.js#L20-L85),
- Ability to route upstream to **OpenRouter**, **Groq**, **Gemini**, or **OpenAI** seamlessly.
- Small targeted upgrades to `ai.js` only when needed: automatic fallback chain (`primary fast -> fallback fast -> null`), per-purpose spend breakdown (`copilot` vs `wa_bot` vs `stt`), and Redis response cache for identical FAQ lookups.
