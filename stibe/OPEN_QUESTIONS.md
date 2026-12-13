# What is built vs. not, and questions for the original Stibe team

## Verified in this build
- Schema applies cleanly; CRM API passes 45/45 end-to-end checks on PostgreSQL; Admin API checked (login, tenant create → CRM login, suspend blocks login, impersonation token accepted by CRM, DB tools, encrypted settings, invoices, enquiries). Both web apps compile and type-check.
- NOT verified: anything needing live third-party credentials (Exotel calls, WhatsApp sending/webhooks, Meta Graph/Ads, Razorpay, Groq/Gemini, SMTP). They are implemented against the providers' documented APIs and return clear "not configured" errors when keys are missing. NOT verified visually in a browser.

## Not implemented yet (stubbed or absent)
1. Call recording → transcript: the AI analysis endpoint takes a transcript; a speech-to-text step is needed (which provider does Stibe use?).
2. WhatsApp flow builder (tables exist, no UI/engine); Instagram DMs; media (images/docs) send/receive.
3. Ads: A/B tests, scale, allocator, holdout, audience sync have list views only (no create/execute logic); autopilot stores config but has no scheduler running rules.
4. Google Sheets sync and Google Calendar two-way sync (credentials stored, no sync job).
5. Redis (queues, rate-limit, scheduled jobs such as reminder notifications and broadcast scheduling) – not used yet.
6. Role-based UI hiding (API enforces roles; menus are not hidden per role), feature-flag gating of pages from `tenant_features`, multi-pipeline, lead scoring, automation rules, email templates UI, file attachments upload.
7. Mobile app / mobile call-log ingestion; G-Fence (explicitly deferred).

## Questions to ask the original CRM people
1. Exact lead-stage → Meta CAPI event mapping and which events they send.
2. How agents are auto-assigned (round-robin? by campaign/source via `agent_source_mappings`?) and the lead-routing rules between tenants.
3. Premium plan price list, seat pricing, GST rules, and what exactly "Premium v2" changes in billing.
4. Which speech-to-text and LLM prompts power Call Analysis and Agent Analysis scoring (score formula).
5. Definition of "Work activity" states (thresholds for active/idle/away) and break rules.
6. Forecast weighting: do they use fixed per-stage probabilities instead of historical win rate?
7. Payments register: exact column list per tenant, the 5 instalment schedule semantics, and how "Pay Mode" ties to Razorpay.
8. Data retention for Trash and recordings; backup/DR expectations.
