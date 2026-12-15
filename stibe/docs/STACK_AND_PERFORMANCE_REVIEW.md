# Stack & Performance Review — Naume CRM + Admin

*Read-only architecture & optimization audit of `stibe/`. No code was changed. Official vendor pricing references cited from public vendor pages checked on 2026-12-15 (FX rate assumed at `1 USD ≈ ₹85`, `1 EUR ≈ ₹92` for INR comparison).*

---

## 1. Hosting & Infrastructure Stack Comparison

### Important Attribution: Verified Official Prices vs Recalled / Extrapolated Estimates
| Item | Source Basis | Status |
|---|---|---|
| **Render** (`Hobby $0`, `Free` sleeps 15m, `Pro $25/mo`, Web/Worker `$7+/mo`, Redis `$10+/mo`) | `render.com` search summary | **Verified** |
| **Vercel** (`Hobby $0` non-commercial ToS only; `Pro $20/seat/mo`) | `vercel.com` pricing & ToS summary | **Verified** |
| **Neon** (`Free 100 CU-hr/mo`, `0.25 CU` min, `Launch $0.106/CU-hr + $0.35/GB-mo`, `Scale $0.222/CU-hr`) | `neon.com` docs & pricing summary | **Verified** |
| **DigitalOcean `BLR1`** (`$4` 512MB, `$6` 1GB, `$12` 2GB, `$24` 4GB/2vCPU Basic Droplets) | `digitalocean.com/pricing/droplets` summary | **Verified** |
| **Hetzner** (`CX22`/`CX32`/`CPX21` EU discontinued → replaced by `CX23`/`CX33`/`CPX12`/`CPX22`; SG `+20–40%`) | Hetzner regional/archival pricing search | **Verified** *(updated)* |
| **Cloudflare R2** (`$0` egress, `$0.0185/GB-mo` paid storage) & **Resend** (`3,000/mo` free, `$20/mo` 50k) | `developers.cloudflare.com`, `resend.com` summaries | **Verified** *(R2 10GB free tier recalled)* |
| **Groq / Gemini** (`whisper-large-v3-turbo` `~$0.04/hr`, File Search free storage/query + `$0.15/1M` index; `llama-3.1-8b-instant`, `llama-3.3-70b-versatile`) | `groq.com`, `ai.google.dev` summaries (`gemini-2.5-flash-lite` `$0.10/$0.40` via aggregator `explainx.ai`) | **Verified** *(Llama USD/1M not in Groq summary)* |
| **20/100-tenant composite totals, Exotel `₹0.40–₹0.80/min`, latency ms, & uptime `%`** | Extrapolated engineering estimates | **Recalled / Estimated** |

### Current Codebase Footprint & Always-Awake Neon Impact
- **Apps:** `crm/api` (Node 22 + Express + optional BullMQ `worker.js`), `crm/web` (Next.js 15 standalone + `/api/*` rewrites), `admin` (Next.js 15 standalone + direct `pg`), `database/` (Postgres 16+/18, 96 table definitions).
- **Critical Finding — 60s Scheduler Keeps Neon Awake 24×7:** `scheduler.js` (`startInProcessScheduler`) queries Postgres every `60s`, whereas Neon's idle auto-suspend waits `5m`. Therefore Neon runs **~730 hrs/month** (`0.25 CU × 730h = 182.5 CU-hours/mo`):
  - **Neon Free (`100 CU-hr/mo` limit):** Exhausted in **~16.6 days/month** (`400 hrs @ 0.25 CU`).
  - **Neon Launch (`$0.106/CU-hr`):** `182.5 × $0.106 = $19.35/month (~₹1,645/mo)` baseline compute alone before storage (`$0.35/GB`) or bursts! *(Increasing scheduler scan interval above 5 min via external cron or batching cuts this dramatically.)*

### Option Comparison (`5` / `20` / `100` Tenants, Always-Awake Neon Reflected)
*(All hosting sums are estimates assuming ~₹85/USD; Exotel & Meta WhatsApp charges are paid directly by tenants.)*

| Metric | Option A: Current Split (Vercel + Render + Neon Always-Awake + R2 + Resend) | Option B: Single VPS Docker (DO Bangalore `BLR1` Droplet + Caddy + R2 Backups) | Option C: Hybrid **(Vercel Pro + Render Singapore Starter + Neon Launch 24×7 + R2 + Resend)** |
|---|---|---|---|
| **5 Tenants (~50 users)** | **~₹4,000/mo** (`Vercel Pro $20` required for commercial ToS + `Render Starter $7` required to avoid 15m sleep + `Neon Launch 24×7 ~$19.35`) | **~₹1,020–₹2,040/mo** (`DO BLR1 $12` 2GB/1vCPU or `$24` 4GB/2vCPU + R2 + Resend Free) | **~₹3,940–₹4,600/mo** (`Vercel Pro $20` + `Render SG Starter $7` + `Neon Launch 24×7 $19.35` + optional R2/Resend) |
| **20 Tenants (~200 users)** | **~₹7,500–₹13,000/mo** *(est. Render Pro `$25` + services + Vercel Pro `$20` + Neon scaling/storage)* | **~₹2,040–₹4,080/mo** (`DO BLR1 $24–$48/mo` 4–8 GB RAM + Cloudflare DNS Free + R2/Resend) | **~₹7,500–₹13,000/mo** *(est. Render Pro + API/Worker + Neon Launch + Upstash + Resend `$20`)* |
| **100 Tenants (~1,000 users)** | **~₹28,000–₹50,000/mo** *(est. multi-node Render + Neon Scale + Vercel Pro + overages)* | **~₹8,500–₹16,000/mo** *(est. Managed DB + `2× 8GB` BLR1 app nodes + R2 + Resend `$20`)* | **~₹30,000–₹52,000/mo** *(est.)* |
| **Latency to India (Estimated)** | 120–260 ms *(US/EU Render ↔ SG Neon double hop)* | **20–45 ms** *(DO `BLR1` Bangalore + local `127.0.0.1` DB)* | 60–110 ms *(Render Singapore + Neon Singapore + Vercel Mumbai edge)* |
| **Backups & Restore** | Neon Launch 7-day PITR + `backup-db-r2.sh` | Cron `backup-db-r2.sh` → R2 + monthly restore drill (**self-managed**) | Neon Launch 7-day PITR + nightly R2 encrypted dumps |
| **Maintenance Effort** | Very Low | Medium (~2 hrs/mo OS/Docker/disk monitoring) | Low |
| **Migration Effort** | None | Low (1–2 hrs using existing `docker-compose.prod.yml` + `Caddyfile`) | Minimal (co-locate Render service in Singapore `sin`) |

### Official Vendor Links Cited
- `https://render.com/pricing` · `https://vercel.com/pricing` · `https://neon.com/pricing` · `https://digitalocean.com/pricing/droplets` · `https://hetzner.com/cloud` · `https://developers.cloudflare.com/r2/pricing` · `https://resend.com/pricing` · `https://upstash.com/pricing` · `https://ai.google.dev/gemini-api/docs/pricing` · `https://groq.com/pricing`

---

## 2. Recommended Stack & Why

### Now (1–5 Tenants / Validation Stage) -> Stay Hybrid PaaS (with Always-Awake Neon Accounting)
- **Keep:** `crm/web` + `admin` on **Vercel Pro (`$20/mo`, required for commercial use)**, `crm/api` on **Render Singapore Starter (`$7/mo`, required so API & scheduler don't sleep)**, **Neon Launch Postgres (`$19.35/mo` always-awake @ `0.25 CU × 730h` + `$0.35/GB`)** co-located in Singapore, **Cloudflare R2 (`$0` < 10GB)**, **Resend Free (`$0`)**, **GitHub Actions CI (`$0`)**, and **no paid Redis** yet.
- **Recomputed "Now" Commercial Monthly Cost:** **~$46.35/mo (~₹3,940/mo)** baseline (before pooled AI tokens or extra DB storage). *(If staying on Hobby/Free during private non-commercial testing only, Neon Free `100 CU-hrs/mo` still runs out mid-month unless the 60s scheduler is paused or slowed beyond 5 minutes.)*

### At 5–20+ Paying Tenants -> Migrate to Option B (**DigitalOcean Bangalore `BLR1` VPS + Cloudflare DNS + R2**)
- **Why:** Moving to a **$12–$24/mo DigitalOcean `BLR1` (Bangalore)** Droplet using your existing `stibe/docker-compose.prod.yml` + `Caddyfile` cuts the ~$46/mo PaaS baseline in half (**~₹1,020–₹2,040/mo**), drops India latency to **~20–45ms**, and keeps `web + admin + api + worker + Postgres + Redis` together without Render sleep or Neon CU-hour meters. *(Note: Hetzner discontinued EU `CX22`/`CPX21` in favor of newer `CX23`/`CPX22` and has no India datacenter, making DO `BLR1` stronger for India telecalling.)*

---

## 3. Ranked No-Stack-Change Optimizations (Concrete Code Targets)

Ranked by **impact & cost reduction ÷ effort**:

### Tier 1 — Immediate High-ROI Wins (S Effort, Low Risk)
| # | Area | Exact File & Line(s) | Change | Expected Saving / Speedup | Effort / Risk |
|---|---|---|---|---|---|
| 1 | **Web / Polling Bug** | `crm/web/src/app/(crm)/messages/page.tsx:35-41` | Add `[convs, thread, sel]` deps to `useEffect` (currently recreates `setInterval` on **every render**) & pause polling when `document.hidden` | Cuts `/whatsapp` DB & bandwidth polling by **70–90%** | S / Very Low |
| 2 | **Web / Search** | `crm/web/src/app/(crm)/leads/page.tsx:16-18, 33` | Debounce `qs` (`250ms`) before updating `query`, matching `Shell.tsx:116` (`150ms`) | Prevents DB query storm on every keystroke | S / Very Low |
| 3 | **API Compression** | `crm/api/src/index.js`, `crm/api/package.json` | Add `compression` middleware (gzip/brotli) for JSON & CSV routes | **65–80% smaller payloads** (`dashboards/sales`, `/leads`, CSV) | S / Very Low |
| 4 | **Batch AI Calls** | `crm/api/src/routes/whatsapp.js:65-66` | Refactor `POST /classify-all` to batch 25 conversations into 1 JSON AI prompt (instead of 100 sequential API calls) | **95% fewer HTTP/AI calls**, ~20× faster | S / Low |
| 5 | **AI Model Routing & Caps** | `crm/api/src/integrations/ai.js`, `calls.js:740`, `webhooks.js:58` | Add `fast` tier (`gemini-2.5-flash-lite` / `llama-3.1-8b-instant`) for classification & coaching JSON, reserving larger models (`llama-3.3-70b-versatile` / `gemini-2.5-flash`) for Naume Bot RAG chat; set `max_tokens` (`200–350`); enforce daily soft warning + hard cap in `tenant_settings` | Significant AI cost reduction + prevents single-tenant bill spikes | S / Low |
| 6 | **Skip Short STT + Lock Once** | `crm/api/src/calls.js:763`, `mobile.js:534` | Skip Whisper STT when `duration_sec < 10` or `transcript` already exists (`WHERE transcript IS NULL`) | Saves **15–25%** of Whisper minutes & eliminates duplicate STT | S / Very Low |
| 7 | **In-Process LRU Cache** | `crm/api/src/util.js` (`getSetting`, `platform`), `auth.js:59`, `misc.js:7` | Add 30s in-process LRU Map (`max 1000`) for `tenant_settings`, `pipeline_stages`, `tenant_features`, & `platform('ai')` with `invalidateSettingCache(tid, key)` on `PUT`/`PATCH` | Removes redundant Postgres roundtrips even when Redis is off | S / Low (must invalidate on all write routes) |
| 8 | **Web Bundle Splitting** | `crm/web/src/app/(crm)/leads/page.tsx`, `settings/page.tsx`, `reports/page.tsx` | Use `next/dynamic` (`ssr: false`) for `LeadDetailsDrawer`, `Recharts` panels, & `SettingsExtras` | **30–40% smaller initial JS** (`calls`/`dashboard` currently `230–233 kB`) | S / Very Low |

### Tier 2 — Database, RAG & Scaling Wins (M Effort)
| # | Area | Exact File & Line(s) | Change | Expected Saving / Speedup | Effort / Risk |
|---|---|---|---|---|---|
| 9 | **RAG Vectors (`pgvector` + HNSW)** | `database/007_rag_knowledge_base.sql`, `crm/api/src/rag.js:85-118` | Migrate `kb_chunks.embedding` from `jsonb` JS cosine loop (`rag.js:27-36, 99-106`) to Postgres `vector(768)` + partial HNSW index *when deployed DB confirms `pgvector`* (note: Neon supports `pgvector`; local Docker `postgres:16` image would need `pgvector/pgvector:pg16` if tested locally). Cache repeated KB Q&A answers for 5 min (hash of `tid + normalized query`) | Avoids O(N) JS vector parsing & repeated embedding API calls | M / Medium (Docker image dependency for local CI) |
| 10 | **Gemini File Search Alternative** | `rag.js`, `ai.js` | Documented comparison: Gemini File Search gives `$0` storage & free query embeddings (`$0.15/1M` index tokens), cutting RAG code, **but** moves tenant FAQs to Google Cloud outside Postgres & locks into Gemini — keep Postgres hybrid RAG as default, offer Gemini File Search only if strict managed-PDF UX is needed | Less code vs vendor lock-in & external data residency | Decision only |
| 11 | **Dashboard Query Consolidation + `ETag`** | `crm/api/src/routes/dashboards.js:51-116` (`/sales`, `/overview`), `reports.js` | Cache dashboard aggregates `30–60s` (currently 20–25s); replace `/sales` `generate_series` correlated subqueries & multi-table `LEFT JOIN` with pre-grouped CTEs; add `pg_trgm` GIN indexes (`leads_name_trgm`, `leads_phone_trgm`) for `ILIKE '%...%'` search (`leads.js:11`); add `ETag` / `Cache-Control: private, max-age=15` | **5–10× faster `/sales` & search** on >50k leads | M / Low |
| 12 | **Keyset Pagination & Trim `SELECT *`** | `crm/api/src/routes/leads.js:20-24`, `calls.js:330` | Replace `OFFSET` with cursor `(created_at, id)` pagination on `/leads` & `/calls` beyond page 1; replace `SELECT l.*` with explicit list columns (defer `custom_fields`/`raw` to drawer `/:id`) | Constant `O(1)` page speed at deep pages; **50% smaller list JSON** | M / Medium (requires frontend cursor `Pager`) |
| 13 | **Webhook Fast-Ack & Queue** | `crm/api/src/routes/webhooks.js:63-95` (`/exotel`, `/meta`) | Persist raw webhook payload with idempotency key (`webhook_events(source, ext_id)`), return `200` immediately, process Graph lead fetch / lead upsert in BullMQ worker (with fallback when Redis off) | Eliminates Meta/Exotel retry duplicates & timeouts | M / Medium |
| 14 | **DB Retention & Maintenance** | `scheduler.js`, new migration | Scheduled purge/archive for `audit_log` (>180d), `activities` (>365d), `work_activity_sessions` (>90d), `password_resets` (used/expired), and expired `call_commands` (>30d) | Keeps Postgres <1 GB on Neon Free/Launch longer | S / Low |
| 15 | **Storage Format & Direct Quotas** | Android app + `storage.js` | Standardize Android recordings on `.m4a`/AAC or **Opus** (`16–24 kbps`, ~10 MB/hr vs 60+ MB MP3); add R2/S3 `bucket` lifecycle rule (auto-delete after `7d`/`45d` per plan); enforce per-tenant `storage_bytes` quota in `upload-url` | **3–5× lower R2 & STT upload bandwidth** | S–M / Low |
| 16 | **Messaging & Call Economics** | `promotions.js`, `dialPolicy.js` | Enforce genuine category rules on WhatsApp: use **Utility** (`₹0.115/msg`) strictly for genuine transactional updates (appointment/fee confirmations) and **Marketing** (`₹0.863/msg`) for promotional broadcasts (never mis-categorize promos as utility); throttle bulk sends (`>= 100ms/msg`); prefer Android dialer over Exotel where eligible | Avoids WhatsApp template rejections + cuts unnecessary VoIP per-minute spend | S / Low |
| 17 | **Observability, Request IDs & Load Test** | `crm/api/src/index.js`, `admin/...` | Add `X-Request-Id` JSON logger (redacting `authorization`, `cookie`, `phone`, `fcmToken`), Sentry Free / Better Stack Free uptime check, Admin **Tenant Cost/Usage Meter**, and `autocannon`/`k6` load test on top 5 endpoints | Pinpoints bottlenecks cleanly; prevents silent quota surprises | M / Very Low |

*(Note on Table Partitioning: Skip table partitioning on `activities`/`exotel_call_logs` until a table exceeds ~10M rows; composite indexes + retention purging keep 50–200 tenants fast without partition complexity.)*

---

## 4. What to Measure First (1-Week Baseline Before Coding Optimizations)

Collect real metrics for 7 days on staging/production before touching heavy architecture:
1. **Top 10 Slowest SQL Queries:** Enable `pg_stat_statements` on Neon (`SELECT calls, round(mean_exec_time::numeric,2) ms, left(query,120) FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10;`).
2. **Endpoint P95 Latency & Payload Sizes:** Log `{ reqId, method, path, status, ms, bytes }` on Express response finish — focus specifically on `/dashboards/sales`, `/dashboards/overview`, `/leads`, `/calls`, and `/ai/chat`.
3. **AI Token & STT Minute Count per Tenant:** Log `prompt_tokens`, `completion_tokens`, `model`, and `duration_sec` on every `ai()` / `transcribeAudio()` call into a lightweight counter so we see which feature spends 80% of tokens.
4. **Before/After Load Test:** Benchmark top 5 endpoints at `25` and `50` virtual concurrent users (`k6` or `autocannon`) before and after Tier 1 tweaks.

---

## 5. Questions For You Before Implementing Changes

1. On **No-Stack-Change Priority**, should I start with the **Tier 1 quick wins** (`messages` polling fix, `leads` search debounce, Express `compression`, batch `classify-all`, small AI model routing, `util.js` LRU cache, and `next/dynamic` splitting)?
2. For **RAG vectors (`pgvector`)**: Confirm whether our CI container in `.github/workflows/ci.yml` can switch from `postgres:16` to `pgvector/pgvector:pg16` (Neon already supports `pgvector`)?
3. What **daily AI cap & recording retention** limits do you want enforced per plan (e.g., Starter vs Growth AI)?
4. Are you ready to upgrade Render API from Free (`spins down`) to **Singapore Starter ($7/mo)** when live customers onboard?
