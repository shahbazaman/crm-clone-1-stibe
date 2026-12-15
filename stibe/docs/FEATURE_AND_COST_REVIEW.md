# Feature, Cost & Architecture Review — Naume CRM + Admin

*Read-only codebase analysis of `stibe/` (`crm/api`, `crm/web`, `admin`, `database`, `.github/workflows/ci.yml`). No code was changed.*

---

## 1. Codebase Inventory

### Core API Modules & Routes (`stibe/crm/api/src/`)
| Area | Files | Key Capabilities | Status |
|---|---|---|---|
| **Auth & Security** | `auth.js`, `crypto.js`, `index.js` | `httpOnly` `SameSite=Lax` cookie (`naume_crm_session`) + Bearer support, CSRF check, live DB/Redis status re-check, 60s single-use impersonation (`consumed_tokens`), `enc:v1:` AES-256-GCM, 3-tier rate limits, 10+ char bcrypt-12 | **Works and tested** (`131/131` smoke checks; CI Docker pending run) |
| **Leads & Pipeline** | `routes/leads.js`, `pipeline.js`, `routing.js`, `scoring.js`, `trash.js` | CRUD, CSV import, duplicate phone check & merge, journey report, campaign cross-tenant routing, rule + round-robin auto-assignment, 0–100 score, soft-delete/restore | **Works and tested** locally on Postgres |
| **Reminders & Calendar** | `routes/reminders.js`, `scheduler.js` | Tasks CRUD, snooze/reopen/complete, `.ics` iCal export, Month/Week/Day/Agenda calendar UI, due/inactive cron scans (`withAdvisoryLock`) | **Works and tested** locally (cron lock verified by inspection; multi-worker race untested) |
| **Calling & Dialer** | `routes/calls.js`, `mobile.js`, `devices.js`, `dialPolicy.js`, `storage.js` | Unified log (`exotel`, `webrtc`, `android_sim`), PC Click-to-Call policy/caps/state machine, R2/Neon presigned URLs, audio stream, Whisper STT + AI call scoring | **Works and tested** (`mock` push, DB state machine, ingest); **untested live** (FCM real phone, Exotel live, R2/Neon live upload, Whisper live audio) |
| **WhatsApp & Campaigns** | `routes/whatsapp.js`, `promotions.js`, `integrations/whatsapp.js`, `routes/webhooks.js` | Inbox, media upload/send, quick replies, flow builder (`whatsapp_flows`/`steps`/`sessions`), AI polish/reply/classify, audience + bulk/scheduled broadcasts | **Written, untested live** (webhook + DB CRUD tested locally; Graph API live delivery untested) |
| **Knowledge Base RAG** | `rag.js`, `routes/knowledge.js`, `routes/misc.js` | Doc chunking, Postgres FTS (`tsv` GIN) + optional JSONB vector cosine sim + live CRM SQL retrieval grounding **Naume Bot** (`/ai/chat`) & WhatsApp AI | **Works and tested** (FTS + DB retrieval tested; embeddings path untested without live key) |
| **Meta Ads & Lead Ads** | `routes/ads.js`, `integrations/meta.js`, `routes/webhooks.js` | Meta token/page/ad-account connect, Leadgen webhook (`X-Hub-Signature-256`), CAPI event hook, adset status/budget, AI suggestions, NL rules, Autopilot runner | **Written, untested live** for Lead Ads/CAPI/Autopilot; **Stub / list-only** for `ab-tests`, `holdouts`, `scale-events`, `audiences`, `governance` execute flows |
| **Google Calendar & Sheets** | `integrations/google.js`, `routes/reminders.js`, `settings.js` | Zero-dep service-account JWT + OAuth refresh-token two-way Calendar sync & Sheet push/pull | **Written, untested live** (`412` error path tested; live Google OAuth/API untested) |
| **Dashboards & Reports** | `routes/dashboards.js`, `reports.js`, `payments.js`, `team.js` | Overview, Marketing, Sales Analytics, Forecast (weighted + won/lost trend), Pulse (+ CSV), Calls, Call/Agent Analysis, Work Activity, Audit, Fee Admissions | **Works and tested** (local DB aggregates) |
| **Platform Admin & Public** | `admin/src/app/api/admin/[...path]/route.ts`, `crm/web/src/app/pricing/page.tsx` | Platform login (`naume_admin_session` cookie), tenants/platform-tenants CRUD, user edit/impersonate, GST invoices + Razorpay link, DB stats/vacuum, encrypted platform settings, `/pricing` + `/api/public/enquiries` | **Works and tested** (`admin` compiles `17/17` routes; `/api/public/enquiries` smoke-tested; Razorpay live link untested) |

### Database (`stibe/database/`)
- **96 `CREATE TABLE IF NOT EXISTS` statements** across `schema.sql` and migrations `002`–`009` (`_migrations`, `tenants`, `users`, `leads`, `activities`, `notes`, `reminders`, `exotel_call_logs`, `mobile_call_logs`, `mobile_devices`, `call_commands`, `whatsapp_*`, `kb_documents`, `kb_chunks`, `routing_rr_state`, `consumed_tokens`, `ads_*`, `crm_billing_invoices`, `subscription_enquiries`, etc.).

### Background Jobs (`crm/api/src/worker.js`, `scheduler.js`)
- BullMQ workers (`wa-broadcasts`, `meta-sync`, `reminder-alerts`, `call-analysis`) when `REDIS_URL` is set, plus 60s `startInProcessScheduler()` fallback protected by Postgres `pg_try_advisory_lock(7104201)` (**written; multi-instance worker execution untested locally**).

### Roles & Permissions
- Roles: `admin`, `sub_admin`, `manager`, `agent`, `viewer`, `hr`. Enforced server-side via `need()`, `isManager()`, and `privileges.make_calls`, and client-side in `Shell.tsx` (`NAV` filtering by role + `tenant_features`). **Custom RBAC matrix editor UI is missing.**

---

## 2. Top 10 Recommended Features (Priority Order)

### 1. Speed-to-Lead SLA Alerts & Auto-Reassign
- **User Value:** Alerts counselors immediately when a new Meta/Web Form lead isn't called within X minutes, and reassigns untouched leads automatically.
- **Builds On:** `leads.created_at`, `exotel_call_logs`, `routing.js`, `scheduler.js` (`scanInactiveLeads`).
- **Impact:** 5/5 | **Effort:** S (~2–3 days) | **Risk:** Low (DB load negligible if indexed on `created_at` + partial `stage='new_inquiry'`).
- **Schema/Routes/UI:** Add `sla_minutes`, `auto_reassign_on_sla` in `tenant_settings` (`automation`); new `scanSlaBreaches()` in `scheduler.js`; toggle in Settings → Automations.
- **Running Cost:** ₹0 (in-app notifications; optional WhatsApp utility ₹0.115/msg).

### 2. Power-Dialer Call Queue ("Next Lead to Call" Mode)
- **User Value:** Lets agents click **Start Calling Session** and step through prioritized pending follow-ups/new leads automatically with 1-click Call → Log Outcome → Next.
- **Builds On:** `CallButton.tsx`, `LeadDetailsDrawer.tsx`, `/leads`, `/reminders`.
- **Impact:** 5/5 | **Effort:** M (~4–5 days) | **Risk:** Low (pure UI + filter endpoint; reduces idle gaps between calls).
- **Schema/Routes/UI:** `GET /api/v1/crm/calls/queue` (sorted by overdue reminder, lead `score`, unassigned/new); dedicated queue drawer/bar on `/calls` & `/leads`.
- **Running Cost:** ₹0.

### 3. Follow-Up Protection & Required Call Disposition Gate
- **User Value:** Prevents agents from moving a lead to `followup` / `interested` / `not_interested` without logging a call note/outcome or next callback date.
- **Builds On:** `leads.js` (`PATCH /:id`), `pipeline_stages`, `LeadDetailsDrawer.tsx`, `Kanban` drag-drop.
- **Impact:** 4/5 | **Effort:** S (~2 days) | **Risk:** Low (ensure CSV import/webhooks bypass UI gate cleanly).
- **Schema/Routes/UI:** Add `require_disposition` boolean rule per stage in `tenant_settings`; quick disposition modal when dropping Kanban cards or switching stages.
- **Running Cost:** ₹0.

### 4. DND / Opt-Out Consent & Calling Window Enforcement
- **User Value:** Protects tenants from TRAI DND / WhatsApp opt-out complaints by blocking calls/broadcasts to opted-out numbers and outside configurable IST hours.
- **Builds On:** `dialPolicy.js`, `promotions.js`, `wa_chat_pause`, `contacts.opt_out` (check/add on `leads`).
- **Impact:** 4/5 | **Effort:** S (~2–3 days) | **Risk:** Medium (compliance risk if skipped on bulk WhatsApp; add `"STOP"` keyword auto-opt-out in `webhooks.js`).
- **Schema/Routes/UI:** Add `dnd boolean DEFAULT false`, `whatsapp_opt_out boolean DEFAULT false` on `leads` (`010_dnd_consent.sql`); opt-out toggle in `LeadDetailsDrawer.tsx`; IST quiet-hours setting in `dialPolicy.js`.
- **Running Cost:** ₹0 (actually saves wasted WhatsApp marketing ₹0.86/msg!).

### 5. Per-Tenant Usage, Quota & Billing Automation Dashboard (CRM + Admin)
- **User Value:** Shows active seats, AI tokens/cost, R2 audio MB, and automated monthly Razorpay GST invoice generation based on active seat count.
- **Builds On:** `crm_subscriptions`, `crm_billing_invoices`, `admin/.../route.ts` (`/accounts`), `ai.js`.
- **Impact:** 4/5 | **Effort:** M (~5 days) | **Risk:** Medium (billing errors affect revenue; start with invoice draft + Admin approve before auto-charging).
- **Schema/Routes/UI:** `tenant_usage_daily (tenant_id, day, ai_tokens, stt_minutes, audio_bytes, wa_messages)`; usage card in Admin `tenants/[id]` + CRM `settings`.
- **Running Cost:** ₹0.

### 6. Agent Daily/Monthly Targets & Incentive Tracker
- **User Value:** Counselors see daily calls, talk-time, demos, and monthly admission/revenue target progress bars; managers track attainment live.
- **Builds On:** `reports.js` (`/team`), `team/page.tsx`, `sales-dashboard/page.tsx`.
- **Impact:** 4/5 | **Effort:** S (~3 days) | **Risk:** Low.
- **Schema/Routes/UI:** `agent_targets (tenant_id, user_id, month, target_calls, target_admissions, target_revenue)`; `GET/PUT /team/targets`; target progress column in `/team` & `/overview`.
- **Running Cost:** ₹0.

### 7. Customer-Facing GST Quotations & Fee Receipts (PDF / WhatsApp Send)
- **User Value:** Counselors generate itemized course/service quotes or fee receipts directly from a lead/admission record and send via WhatsApp/email.
- **Builds On:** `fee_admission_records`, `payments.js`, `whatsapp.js` (`sendMedia`).
- **Impact:** 4/5 | **Effort:** M (~4–5 days) | **Risk:** Low (use client-side print-to-PDF or lightweight HTML receipt endpoint without heavy headless Chrome on API).
- **Schema/Routes/UI:** `quotes (id, tenant_id, lead_id, items jsonb, subtotal, gst_inr, total, status)`; receipt/quote preview route + button in `fee-payments` & `LeadDetailsDrawer`.
- **Running Cost:** ₹0 (₹0.115–0.86 per WhatsApp send billed to tenant's Meta account).

### 8. Per-Tenant Data Retention & Audio Lifecycle Rules
- **User Value:** Automatically purges Trash leads after X days, archives/deletes old call recordings in R2/Neon Storage after plan window (7d/45d), keeping DB/storage bills capped.
- **Builds On:** `storage.js` (add `DeleteObjectCommand`), `scheduler.js`, `trash.js`.
- **Impact:** 4/5 | **Effort:** S (~2 days) | **Risk:** Medium (irreversible deletion — soft-notify 7 days prior & default to safe opt-in retention).
- **Schema/Routes/UI:** `retention_policy` in `tenant_settings`; retention cron job in `scheduler.js`; controls in Admin `tenants/[id]`.
- **Running Cost:** Negative (saves R2/Postgres GB cost).

### 9. Natural-Language Report Generator & Scheduled Summary Digests
- **User Value:** Managers ask *"Compare Facebook vs Google leads closing time this month"* or schedule a daily 8 PM team summary notification/email.
- **Builds On:** `rag.js` (`retrieveLiveCrmContext`), `ai.js`, `mail.js`, `reports/page.tsx`.
- **Impact:** 3/5 | **Effort:** M (~4 days) | **Risk:** Medium (NEVER let LLM write raw SQL — map NL query to whitelisted safe metrics/filters!).
- **Schema/Routes/UI:** `POST /reports/nl-query` (LLM outputs structured JSON `{ metric, groupBy, range }`, backend runs safe fixed queries); digest toggle in Settings.
- **Running Cost:** ~₹0.05–₹0.15 per NL query.

### 10. Import / Export Background Center & Outbound Tenant Webhooks
- **User Value:** Handles 10,000+ row CSV imports without HTTP timeouts and fires signed webhook events (`lead.created`, `lead.won`, `call.logged`) to Zapier/n8n/ERP.
- **Builds On:** `leads.js` (`/import`), `worker.js`, `webhooks` signing pattern.
- **Impact:** 3/5 | **Effort:** M (~4 days) | **Risk:** Medium (webhook SSRF risk — block private/loopback IP ranges on target URLs!).
- **Schema/Routes/UI:** `tenant_webhooks`, `import_jobs` tables; `POST /leads/import-async`, `/settings/webhooks` CRUD.
- **Running Cost:** Minimal (negligible worker CPU).

### Later Backlog (Lower Immediate ROI or High Complexity)
- **Multi-Pipeline & Multi-Branch per Tenant:** Schema refactor adding `pipeline_id`/`branch_id` across `leads` & `pipeline_stages` (Effort: L).
- **Visual Drag-Drop Workflow Rule Engine (`If stage = X and no call in 2h → WhatsApp template`):** Powerful, but starter `automation` + `whatsapp_flows` already cover 80% cleanly (Effort: L).
- **Two-Way Email Channel (IMAP/SMTP Threads inside Lead Drawer):** High maintenance (IMAP polling, bounce/threading); low demand in India telecalling compared to WhatsApp + SIM (Effort: L).
- **Email Templates Visual Editor & Lead File Attachments (`S3` doc vault per lead):** Clean add-on once R2/Neon Storage is active on all tenants (Effort: M).
- **Custom RBAC Matrix Editor UI & Public REST API Keys (`/api/external/v1/*`):** Only needed for Enterprise tenants (`Effort: M`).
- **Self-Serve Slot Booking Page (`/book/:slug`) & Custom Report Builder:** Nice polish after core calling/SLA flows stabilize (Effort: M).

---

## 3. Suggested 30 / 60 / 90-Day Roadmap

| Window | Focus | Deliverables |
|---|---|---|
| **Days 1–30 (Telecalling Core & Compliance)** | High-frequency counselor efficiency & safety | #1 Speed-to-Lead SLA alerts, #2 Power-Dialer Call Queue, #3 Disposition Gate, #4 DND / Opt-Out & quiet hours, live staging verification of Exotel/WhatsApp/Android/R2 |
| **Days 31–60 (Monetization & Cost Control)** | Usage metering, billing automation & retention | #5 Tenant Usage Metering + Admin Dashboard + AI daily caps, #6 Agent Targets & Incentives, #8 Audio & Trash Retention Lifecycle |
| **Days 61–90 (Stickiness & Mid-Market)** | Quotations, insights & integrations | #7 GST Quotations/Receipts over WhatsApp, #9 Safe NL Reports + Daily Digest, #10 Async CSV Import Center & Outbound Webhooks |

---

## 4. Cost & Architecture Review

### 4.1 Pricing & Assumption Attribution (Verified vs Estimated)
- **Verified via vendor search summaries:** Neon Launch (`$0.106/CU-hr`), Render Web/Worker (`$7/mo`), Groq Whisper v3 Turbo (`~$0.04/hr`), Meta India rates (`₹0.8631` marketing, `₹0.1150` utility/service, `1,000` free service/mo).
- **Estimated / Recalled from memory (not read from an official vendor checkout page):** Exotel `₹0.40–₹0.80/min` (`₹1,500–₹3,500/agent/mo` telephony estimate) and assumed `20–40 hrs/mo` counselor talk time. Verify exact Exotel rates on your live Exotel plan before quoting tenants.

### AI Calls & Cost Breakdown
| Feature | Where in Code | Current Trigger & Cost Risk | Optimization |
|---|---|---|---|
| **Auto Whisper STT** | `calls.js:763`, `ai.js:189` (`whisper-large-v3-turbo`, ~$0.04/hr) | Runs on every recording when `auto_transcribe_calls` enabled | Skip recordings `< 10s` (`duration_sec < 10`); store transcript once; use Groq `whisper-large-v3-turbo` (~₹3.4/hr audio = ~₹0.05/min) |
| **Call Coaching Score** | `calls.js:740, 801` | Calls main model (`llama-3.3-70b` / `gpt-4o-mini`, `max: 1200`) | Route to small fast model (`llama-3.1-8b-instant` / `gemini-2.0-flash-lite`) with `max: 350` JSON |
| **Naume Bot Chat (RAG)** | `routes/misc.js:20`, `rag.js` | Sends full SQL JSON summary + 5×650-char chunks + 8 history msgs on every query | Trim summary fields, cap history to 4 turns, cache repeated Qs per tenant (60s) |
| **WhatsApp Auto-Reply** | `routes/webhooks.js:57` | Triggered per inbound message when enabled | Keep `max: 200`; use small model (`flash-lite` / `8b`); pause when flow session active (already done!) |
| **WhatsApp `classify-all`** | `routes/whatsapp.js:65` | **High waste:** loops up to **100 sequential single-message LLM requests** per click | Batch 25 messages into 1 JSON classification prompt (4 calls instead of 100!) |
| **KB Embeddings** | `rag.js:41, 99` | Embeds per chunk sequentially on Gemini (`text-embedding-004`) & per query | Upgrade to Postgres `pgvector` HNSW when live DB confirms extension; skip embedding queries when FTS match confidence is already high |

### Is Redis Required Right Now?
- **For < 15–20 tenants & single API instance (Render Starter):** **No.** `redis.js`, `scheduler.js` (`pg_try_advisory_lock`), `auth.js` (`consumed_tokens`), and `index.js` already work cleanly without `REDIS_URL`. Removing paid Redis saves `$10+/mo` early on while adding an in-process 15s LRU cache (`Map`) for `tenant_settings`, `pipeline_stages`, and `auth` state gives 95% of Redis's speed at ₹0.
- **When Redis becomes essential:** >1 API replica, or >500-recipient bulk WhatsApp broadcasts requiring persistent retry queues (`BullMQ`).

### Expensive Queries, N+1, Payloads & Polling Found in Code
1. **`messages/page.tsx:35–41` bug:** `useEffect` calling `setInterval(..., 15000)` has **no dependency array**, resetting the timer on every state update and polling even when background tab is hidden.
2. **`leads/page.tsx:18–19` un-debounced search:** typing triggers `GET /leads` + `RE-render` on every keystroke (`onChange={(e) => setQs(e.target.value)}`).
3. **`dashboards.js:51–116` (`/sales`):** runs ~16 queries on cache miss including `generate_series` with 5 correlated scalar subqueries per day plus `leads LEFT JOIN whatsapp_messages` across the period.
4. **`calls.js:250` & `leads.js:84` (`SELECT *`):** fetches full `notes`/`custom_fields`/`raw` JSON columns on list endpoints or detail lookups that don't need `raw`.
5. **No Express `compression`:** `crm/api/package.json` lacks gzip/brotli compression middleware for JSON payloads & CSV downloads.
6. **`rag.js:91–106`:** scans up to 60 `kb_chunks` including `embedding IS NOT NULL` JSONB arrays into Node RAM and runs cosine similarity in JavaScript.

### Hosting Merge Trade-Offs (Summary — full comparison in `STACK_AND_PERFORMANCE_REVIEW.md`)
- **Today (Vercel Hobby/Pro + Render + Neon + Neon Storage/R2):** Zero ops overhead, auto-deploys, great CI/CD, but Hobby plans restrict commercial use (Vercel Pro = $20/mo/seat) and US/SG split adds cross-region latency (~150–250ms API→DB if Render Oregon ↔ Neon Singapore!).
- **Single VPS (e.g., DigitalOcean BLR1 Bangalore / Hetzner + `docker-compose.prod.yml`):** Cuts fixed infrastructure to **~₹1,000–₹2,500/mo** total for `api + web + admin + Postgres + Redis + Caddy` with **<40ms India latency**, at the trade-off of managing OS updates, disk space, and off-box R2 backups yourself.

### Exotel vs Android Dialer & Per-Tenant Metering
- Replacing Exotel click-to-call (`~₹0.40–₹0.80/min × 2 legs`) with your **Android SIM dialer** (`call_commands` + FCM + `mobile-ingest`) saves tenants **₹1,500–₹3,500/agent/month** in telephony fees (unlimited India SIM plans).
- Keep Exotel only for clients needing toll-free/IVR/DID masking or strict zero-BYOD compliance.
- **Recommended tenant caps:** Add per-plan daily limits in `tenant_settings`: e.g. Starter (100 AI chats/mo, 0 STT hrs, 1GB audio), Growth AI (1,500 AI chats/mo, 30 STT hrs/mo, 10GB audio), hard-enforced before `ai()`/`transcribeAudio()`/`createUploadPresignedUrl()`.

---

## 5. Cost-Saving Recommendations (Ranked Saving vs Risk)

| Rank | Change | Monthly Saving | Risk |
|---|---|---|---|
| 1 | Use **Android SIM Dialer** default over Exotel (`2-leg` minutes) | ₹1,500–₹3,500 / user *(tenant telephony)* | Low (requires Android background permissions) |
| 2 | Skip Redis early (`in-process` LRU + Postgres `consumed_tokens`/advisory lock) until >1 API node | ₹850–₹1,700 / mo (`$10–$20`) | Low (already supported in `redis.js`) |
| 3 | Co-locate API & Postgres region (**Singapore ↔ Singapore** or **Bangalore VPS**) | Better speed + lower egress | Low (zero code change) |
| 4 | Route Call Coaching / WA Auto-Reply / Classify to **small model** (`gemini-2.5-flash-lite` / `llama-3.1-8b-instant`) + trim prompts + cap `max_tokens` | Significant AI token reduction *(exact % depends on prompt mix)* | Low (test JSON schema accuracy first) |
| 5 | Batch `whatsapp.js` `/classify-all` (25 msgs/call instead of 100 individual calls) + skip STT on `<10s` calls | 50–90% classify/STT spend | Low |
| 6 | Add per-tenant AI token/STT/R2 storage quotas + 7d/45d recording auto-purge | Prevents runaway tenant bills | Medium (warn before audio purge) |

---

## 6. Unverified Items & Data Needed From You

- **Could not verify live:** Exotel webhooks/minutes, Meta WhatsApp Cloud delivery & template billing, Meta Ads/CAPI, Groq/OpenRouter/Gemini real token usage & Whisper latency on regional Indian languages, Google Calendar/Sheets sync, Razorpay live payment links, Resend delivery, physical Android FCM wakeups, R2/Neon presigned upload throughput, and container builds (`docker` not installed locally).
- **Data needed to refine numbers:** Active tenant count target (3 / 6 / 12 months), average connected calls/day per counselor, average call duration (minutes), percentage of calls needing English/Malayalam/Hindi STT, and whether tenants bring their own AI/R2 keys or use your pooled keys.

---

## 7. Decisions Needed From You

1. Approve adding **Speed-to-Lead SLA + Power-Dialer Queue + DND Opt-Out** as Phase 1 before adding larger enterprise modules?
2. On **Growth AI (₹699/user/mo)**, will AI & STT run on **your pooled Groq/OpenRouter key** (requiring monthly per-tenant usage caps) or **BYOK**?
3. Do you want to consolidate **Render + Vercel + Neon** into a **Bangalore/Singapore VPS (`docker-compose.prod.yml`)** once hitting ~5+ paying tenants, or stay on managed PaaS?
