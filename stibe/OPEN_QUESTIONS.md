# Platform Status & Remaining Business Questions

## Verified in this build
- **PostgreSQL schema & migrations (`001`–`008`)**: Apply transactionally via `npm run migrate` with `_migrations` tracking.
- **CRM API (`crm/api`)**: Passes all end-to-end smoke checks (`npm test`) on PostgreSQL, covering leads, pipeline, reminders, Exotel webhooks, Android SIM dialer/ingest, Whisper STT + AI call scoring, Postgres hybrid RAG knowledge base, round-robin/rule lead routing, lead scoring, duplicate detection, WhatsApp flows & scheduled broadcasts, Google sync endpoints, Meta Ads autopilot, tenant isolation, suspended-tenant enforcement, and rate limits.
- **CRM Web (`crm/web`) & Platform Admin (`admin`)**: Both Next.js 15 apps type-check (`npx tsc --noEmit`) and build (`npm run build` with `standalone` output).
- **Caching, Queues & Scheduler (`crm/api/src/redis.js`, `worker.js`, `scheduler.js`)**: Redis cache-aside with per-tenant version invalidation, BullMQ workers (`wa-broadcasts`, `meta-sync`, `reminder-alerts`, `call-analysis`), and Postgres advisory-locked scheduler preventing duplicate job execution across worker and API processes.
- **Security Hardening**: Production startup rejects missing/placeholder secrets; encryption writes versioned `enc:v1:` AES-256-GCM envelopes (backward-compatible with legacy base64); `auth()` rejects URL `?token=` params and enforces live user/role/tenant status; impersonation uses 60-second single-use exchange tokens; Meta webhooks verify `X-Hub-Signature-256` with `timingSafeEqual`; pagination parameters are clamped.

## Not verified live (requires real provider credentials / device)
Anything requiring live external provider accounts cannot be claimed verified in automated CI without credentials:
- Exotel click-to-call & status callbacks
- Meta WhatsApp Cloud API live message delivery & webhook signature verification from Meta
- Meta Lead Ads live Graph API sync, Ads Manager mutations, and CAPI events
- Groq / OpenRouter / Gemini live LLM completions & Whisper audio transcription
- Google Calendar & Google Sheets live OAuth / service-account sync
- Razorpay live payment links / checkout verification
- Resend / SMTP live inbox delivery
- Firebase Cloud Messaging push delivery to a physical Android device
- Cloudflare R2 / Neon Object Storage live presigned upload & DB backup restore test

## Remaining Product / Business Decisions (from original reference team)
1. **Multi-pipeline support, email templates UI, & lead file attachments**: Confirm priority and whether tenants share one default pipeline or need per-branch pipelines.
2. **Instagram DMs**: WhatsApp is implemented; confirm whether Instagram Messenger Graph API is needed later.
3. **Meta Ads A/B tests, holdouts, scale & allocator execution**: List views and NL pause/autopilot exist; confirm exact automated budget-scaling thresholds before enabling unsupervised mutations.
4. **Pricing & Billing rules**: Finalize Premium vs Pro plan limits, GST invoicing rules, and `premium_v2` billing semantics.
5. **Data retention**: Confirm retention windows for Trash auto-purge, `call_commands` TTL, and R2 call recordings.
