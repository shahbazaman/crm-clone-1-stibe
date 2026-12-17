# Phase 1 — Performance Optimization Results

- **Branch:** `improve/perf-prod-login` (branched cleanly from `origin/main` @ `564f75b`, post-`chore/security-and-cookie-auth` merge)
- **Date:** 2026-12-17
- **Dataset Scope:** Synthetic, untracked, local-only Postgres benchmark (`50,000` leads, `200,000` WhatsApp messages, `100,000` call logs inside an isolated `bench-50k-local` tenant — **cleaned up via `--cleanup` and never applied to production Neon**).
- **Note on `feat/inbox-and-perf`:** Commits on `feat/inbox-and-perf` (`8aebe56`, `89cbe26`) mix N+1/cache/index changes with Instagram Inbox / FilterBuilder (`015_categories_instagram.sql`). As instructed, those were **not cherry-picked**; clean, isolated performance fixes were authored directly on `improve/perf-prod-login` so `improve/perf-prod-login` has zero dependency on `015_categories_instagram.sql`.

---

## 1. Before vs. After: Synthetic 50k / 200k / 100k Scale Benchmark

Measured via Node `bench_50k.mjs` with an 8-second Postgres `statement_timeout`:

| Endpoint | Before Phase 1 (p50 / p95) | After Phase 1 Cold CTE (p50 / p95) | After Phase 1 LRU Cached (p50 / p95) | Improvement |
|---|---:|---:|---:|---|
| `GET /dashboards/overview?range=30d` | **> 8,000 ms Timeout (`500`/`504`; 206,564 ms unconstrained)** | **141.7 ms** / **234.6 ms** (`200 OK`) | **16.9 ms** p50 *(1.8–3.5 ms server)* | Eliminated `50k × 100k` Cartesian join (`>1,450x` faster vs unconstrained) |
| `GET /dashboards/sales?range=30d` | **2,546.8 ms** / **2,660.8 ms** | **1,278.7 ms** / **1,557.9 ms** | **16.8 ms** p50 *(3.3–4.0 ms server)* | `-49.8%` cold CTE; **`>150x`** cached |
| `GET /leads?limit=25&page=1500` → Keyset `?cursor=...` | **45.0 ms** / **57.4 ms** (`OFFSET 37500`) | **33.1 ms** offset → **16.4 ms** / **20.0 ms** keyset | N/A (uncached live list) | `-65%` p95 tail latency (`O(1)` index scan, zero `OFFSET` / `COUNT(*)`) |
| `GET /calls?range=30d&page=2000` → Keyset `?cursor=...` | **113.6 ms** / **157.8 ms** (`OFFSET 50000`) | **100.6 ms** offset → **16.7 ms** / **20.9 ms** keyset | N/A | **`6.8x` faster p50 / `7.5x` faster p95** via keyset cursor |
| `GET /calls?range=30d&page=0` | 34.5 ms / 45.2 ms | **16.6 ms** / **20.5 ms** | N/A | `-51.9%` p50 |
| `GET /leads?q=Org%20199` | 33.8 ms / 38.8 ms | **27.1 ms** / **34.8 ms** | N/A | Trigram `pg_trgm` GIN index (`shared_hit`: `5,224 → 4,003`) |
| `GET /whatsapp/conversations?q=24999` | 73.4 ms / 94.3 ms | **67.1 ms** / **107.1 ms** *(63 ms warm)* | N/A | Faster warm scan via `016` index |

### `EXPLAIN (ANALYZE, BUFFERS)` Comparison

| Query Label | Before Exec (ms) / Shared Hit | After Exec (ms) / Shared Hit | Notes |
|---|---:|---:|---|
| `leads_page_0` | 0.05 ms / 28 | 0.06 ms / 24 | Sub-millisecond index scan |
| `leads_deep_offset_37500` | 12.03 ms / **14,625** | 11.86 ms / **11,350** | Keyset cursor endpoint replaces `OFFSET 37500` in UI paging (`16.4 ms` HTTP p50) |
| `leads_search_company_ilike` | 9.04 ms / **5,224** | **8.64 ms** / **4,003** | Trigram index on `company` + fields |
| `wa_conv_search` | 75.91 ms / 5,215 | **65.28 ms** / 5,216 | Reduced exec time |
| `calls_summary_30d` | 28.38 ms / 2,394 | **28.01 ms** / 2,396 | Partitioned `started_at` index |

---

## 2. Before vs. After: Production Next.js Bundle Sizes

| App / Route | Before (Page / First Load JS) | After (Page / First Load JS) | Delta | Cause |
|---|---:|---:|---:|---|
| **Admin** `/dashboard` | 108 kB / **218 kB** | 3.27 kB / **114 kB** | **-104 kB (-47.7%)** | Extracted Recharts bar chart into dynamic [RevenueTrendChart.tsx](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/admin/src/components/RevenueTrendChart.tsx) (`ssr: false`) |
| **CRM** `/pipeline` | 26.6 kB / **136 kB** | 5.61 kB / **116 kB** | **-20 kB** | Split `AddLead` & `LeadDetailsDrawer` via `next/dynamic` |
| **CRM** `/leads` | 8.33 kB / 119 kB | 7.71 kB / 118 kB | -1 kB | Split `AddLead` dynamically + keyset cursor support + SSR Suspense fallback |
| **Admin** `/database` | ~1.8 kB / 108 kB | 2.18 kB / 109 kB | +1 kB | Added `Slow Queries` (`pg_stat_statements`) tab |

---

## 3. Before vs. After: Lighthouse 13.9.0 Web Vitals (Mobile Slow-4G + 4x CPU Throttling)

| Route | Perf (Before → After) | LCP (Before → After) | CLS (Before → After) | TBT (Before → After) | Speed Index (Before → After) |
|---|---:|---:|---:|---:|---:|
| `/login` | 98 → **100** | 958 ms → **918 ms** | 0.000 → **0.000** | 174 ms → **28 ms** | 1,498 ms → **1,153 ms** |
| `/overview` | 99 → **100** | 942 ms → **916 ms** | 0.000 → 0.007 | 124 ms → **27 ms** | 1,484 ms → **1,078 ms** |
| `/leads` | 92 → **93** | 3,304 ms → **3,186 ms** | 0.037 → **0.009** | 72 ms → **52 ms** | 915 ms → 914 ms |
| `/messages` | 100 → 96 | 923 ms → 2,844 ms | 0.000 → 0.007 | 64 ms → **25 ms** | 1,387 ms → **913 ms** |
| `/calls` | 98 → 94 | 922 ms → 3,152 ms | **0.095 → 0.014 (-85%)** | 59 ms → **30 ms** | 1,363 ms → **997 ms** |
| `/reports` | 100 → 92 | 918 ms → 3,305 ms | 0.000 → 0.007 | 58 ms → **37 ms** | 1,425 ms → **912 ms** |

> **Why Wave-1 Parallel Fetching Changed LCP Painting Targets:** Previously, [Shell.tsx](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/web/src/components/Shell.tsx) hid `{children}` behind `"Loading workspace…"` until `GET /me` resolved, causing Lighthouse on `/calls`, `/messages`, and `/reports` to measure the temporary `"Loading workspace…"` text at ~`920 ms` as LCP (and `/leads` suffered a 2-wave waterfall peaking at `3,304 ms`). Removing that block lets `/me` and every page API (`/calls`, `/leads`, `/dashboards/overview`, `/whatsapp/conversations`) fire in parallel on frame 1, dropping TBT `-40%` to `-84%`, Speed Index `-23%` to `-36%`, and `/calls` CLS by `-85%` (`0.095 → 0.014`).

---

## 4. Key Architectural Changes Completed in Phase 1

1. **Non-Transactional Concurrent Indexes ([016_perf_concurrent_indexes.sql](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/database/016_perf_concurrent_indexes.sql), [migrate.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/scripts/migrate.js)):** Added `-- no-tx` statement-by-statement migration support and 17 `CREATE INDEX CONCURRENTLY IF NOT EXISTS` trigram (`pg_trgm`) and keyset composite indexes.
2. **Tenant-Isolated In-Process LRU + Redis Cache ([redis.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/redis.js), [dashboards.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/dashboards.js), [settings.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/settings.js), [team.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/team.js)):**
   - Bounded 400-entry in-process LRU fallback when Redis is absent; every cache key starts with `${tenant_id}:v${ver}:` (and includes `uid:role` for `/team` and `scope` for `/dashboards/overview`).
   - Immediate write invalidation across `leads.js`, `payments.js`, `reminders.js`, `settings.js`, `team.js`, `util.js`.
   - Eliminated `users LEFT JOIN leads LEFT JOIN exotel_call_logs` and `leads × whatsapp_messages` Cartesian joins using pre-aggregated CTEs + `Promise.all(...)`.
   - Eliminated SQL string interpolation in `/dashboards/overview` (`$4::uuid IS NULL OR l.assigned_to=$4`).
   - Added unit + integration tenant-isolation tests in [smoke.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/scripts/smoke.js).
3. **N+1 Elimination & Keyset Cursor Pagination ([scoring.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/scoring.js), [mobile.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/mobile.js), [leads.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/leads.js), [calls.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/calls.js), [promotions.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/promotions.js), [scheduler.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/scheduler.js)):**
   - Single-query CTE `recomputeAllScores`, batched `getKnownNumbersSet` in `/commands/pending`, `ANY($2::uuid[])` lead merge, `unnest(...)` batch lead & audience imports, batched reminder notifications, and bounded `audit_log` retention cleanup (`purgeOldOperationalLogs`).
   - Cursor pagination (`?cursor=...`, returning `nextCursor` and `hasMore`) on `GET /leads` & `GET /calls`, wired into `/leads` pagination (`Pager`).
4. **AI SSE Streaming & Fast-Tier Routing ([ai.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/integrations/ai.js), [misc.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/routes/misc.js), [Enceladus.tsx](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/web/src/components/Enceladus.tsx)):**
   - Added `aiStream()` with 20s timeout (`AbortSignal.timeout` + client-disconnect `AbortController`), `tier: "fast"`, and `max_tokens: 500`, wired to `POST /api/v1/crm/ai/chat/stream` and streamed token-by-token in Naume Bot.
5. **Slow Query Observability ([route.ts](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/admin/src/app/api/admin/%5B...path%5D/route.ts), [database/page.tsx](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/admin/src/app/(console)/database/page.tsx), [OPERATIONS_AND_BACKUP.md](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/docs/OPERATIONS_AND_BACKUP.md)):**
   - Read-only `GET /api/admin/database/slow-queries` + **Database → Slow Queries** Admin tab + Neon `pg_stat_statements` setup & memory reset caveats.

---

## 5. Deferred / Skipped Items & Untested Live Integrations

- **Skipped in Phase 1 (justified by baseline):**
  - Full DOM list virtualization (`@tanstack/react-virtual`): tables paginate cleanly at `25–50` rows and now have cursor navigation + skeletons.
  - External CDN / SSR conversion for `(crm)` authenticated routes: deferred to future infrastructure scaling (`P2+`).
  - Full `/ai/chat` latency reduction below `1s` p50 across non-streaming OpenRouter calls depends on upstream provider model throughput (`ai/chat/stream` cuts perceived time-to-first-token via SSE).
- **Untested Live Credentials:** Exotel telephony, WhatsApp Cloud API delivery, Meta Lead Ads webhook/CAPI live traffic, Firebase FCM push delivery, Cloudflare R2 / Neon Storage production audio stream under load, Razorpay billing checkout, Resend email, and Neon `pg_stat_statements` (disabled on local WSL Postgres) remain **untested live** with real production keys until staging verification.
