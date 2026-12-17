# Phase 0 — Baseline Measurements & Bottleneck Audit

- **Branch:** `improve/perf-prod-login` (branched from `origin/main` @ `564f75b`, confirming `chore/security-and-cookie-auth` `d676808` is already merged).
- **Date:** 2026-12-17
- **Important Note:** Zero feature changes made in Phase 0; only structured HTTP request logging (`{requestId, method, path, status, ms, bytes}` with path redaction in [index.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/index.js#L26-L56)) and normalized AI/STT telemetry (`{tenantId, model, provider, tokens, audioSeconds}` in [ai.js](file:///c:/Users/User/Downloads/stibe-crm-and-admin/stibe/crm/api/src/integrations/ai.js#L82-L96)) were verified/updated.

---

## 1. Request Timing & AI/STT Structured Logging Added/Verified
- **HTTP request log sample (observed on local API):**
  ```json
  {"ts":"2026-12-17T07:57:56.976Z","type":"http","requestId":"498a1d18-9863-448b-b0fa-fa90fa57a46f","method":"GET","path":"/api/v1/crm/leads","status":200,"ms":18,"bytes":0}
  ```
  Query strings are stripped, `/auth/reset/:token` is redacted to `/auth/reset/[redacted]`, and numeric phone numbers/emails in URL paths are redacted. `/health` logs only on `>= 500` unless `LOG_HEALTH=true`.
- **AI/STT usage log sample (observed via `/api/v1/crm/ai/chat`):**
  ```json
  {"ts":"2026-12-17T07:43:19.891Z","type":"ai_usage","tenantId":"c7fc8eef-dfe2-4000-8c68-606dee3acca1","model":"openai/gpt-4o","provider":"openrouter","tokens":178,"audioSeconds":0,"aiCalls":1,"sttCalls":0,"tier":"default","byok":false,"ms":1710}
  ```

---

## 2. Database Query Audit (`pg_stat_statements` & `EXPLAIN ANALYZE`)
- **`pg_stat_statements`:** Not installed on the local development Postgres instance (`relation "pg_stat_statements" does not exist`), so live production top-10 cumulative SQL counters could not be queried locally. *(Production Neon Postgres can enable `pg_stat_statements` / Neon Monitoring query stats once inspected on live Neon.)*
- **`EXPLAIN (ANALYZE, BUFFERS)` on Core Queries (200 seeded leads, 100 calls, warm local Postgres):**

| Query Label | Planning (ms) | Execution (ms) | Root Node | Shared Hit / Read |
|---|---:|---:|---|---:|
| `leads_list` (`LIMIT 25`) | 0.36 | 0.11 | `Limit` | 4 / 0 |
| `leads_search_ilike` (`name/phone/email ILIKE`) | 0.47 | 0.13 | `Limit` | 10 / 0 |
| `calls_summary` (30d agg) | 0.24 | 0.21 | `Aggregate` | 15 / 0 |
| `dashboard_sales_trend` (30d group) | 0.25 | 0.17 | `Aggregate` | 8 / 0 |
| `wa_conversations` (`DISTINCT ON`) | 0.14 | 0.05 | `Unique` | 4 / 0 |
| `reminders_due` (`LIMIT 50`) | 0.34 | 0.13 | `Limit` | 4 / 0 |

> **Caveat:** Local DB had only 200 synthetic leads so tables stay memory-resident in shared buffers (`< 1 ms`). On larger multi-tenant tables (`10k–100k+` leads), `ILIKE` on unindexed search columns (`company`, `campaign`, `ad_set`, `city`, `state`) and `regexp_replace(phone)` in `/search`, plus N+1 loops (`scoring.js` `recomputeAllScores`, `mobile.js` `/commands/pending`, `leads.js` `import`/`duplicates/merge`, `promotions.js` bulk inserts, `scheduler.js` notifications) degrade linearly with row count.

---

## 3. API Endpoint Latency (`p50` / `p95` over 25 requests each, local API + local Postgres)

| Endpoint | HTTP Status | p50 (ms) | p95 (ms) | Min (ms) | Max (ms) |
|---|---:|---:|---:|---:|---:|
| `GET /api/v1/crm/leads?limit=25` | 200 | 16.4 | 21.1 | 11.4 | 23.4 |
| `GET /api/v1/crm/leads?q=Bench&limit=25` | 200 | 16.4 | 25.2 | 8.6 | 26.2 |
| `GET /api/v1/crm/calls?range=30d&page=0` | 200 | 15.5 | 25.2 | 6.3 | 25.6 |
| `GET /api/v1/crm/dashboards/overview?range=30d` | 200 | 48.0 | 54.9 | 35.3 | 58.3 |
| `GET /api/v1/crm/dashboards/sales?range=30d` | 200 | 32.9 | 47.7 | 22.2 | 124.0 |
| `POST /api/v1/crm/ai/chat` *(OpenRouter `openai/gpt-4o`)* | 200 / 502 | **1243.6** | **3321.6** | 1030.9 | **25241.7** |

> **Notes:**
> - `GET /dashboards/overview` and `GET /dashboards/sales` are uncached on Postgres and run 9+ aggregate queries per hit (`48 ms` local -> ~`250–600 ms+` over WAN to Neon ap-southeast-1 on Render).
> - `POST /ai/chat` hit 2 transient upstream `502` failures (rate-spike & 25s timeout) during 25 burst requests and buffers the entire response without streaming. Live STT/WhatsApp/Meta/Exotel/Razorpay/FCM remain **untested live** in this baseline run.

---

## 4. Production Next.js Bundle Sizes (Before Phase 1)

### CRM Web (`stibe/crm/web`, Next.js 15.5.29 — Shared First Load JS: `103 kB`)
| Route | Page JS | First Load JS |
|---|---:|---:|
| `/login` | 8.41 kB | 115 kB |
| `/overview` | 13.9 kB | 120 kB |
| `/leads` | 8.33 kB | 119 kB |
| `/messages` | 8.65 kB | 115 kB |
| `/calls` | 7.99 kB | 122 kB |
| `/reports` | 7.18 kB | 118 kB |
| `/sales-dashboard` | 7.43 kB | 118 kB |
| `/dashboard` | 6.29 kB | 117 kB |
| `/pipeline` | **26.6 kB** | **136 kB** |
| `/settings` | 12.6 kB | **123 kB** |

### Admin Web (`stibe/admin`, Next.js 15.x — Shared First Load JS: `103 kB`)
| Route | Page JS | First Load JS |
|---|---:|---:|
| `/login` | 3.41 kB | 109 kB |
| `/dashboard` | **108 kB** | **218 kB** |
| All other admin pages | 1.4–2.8 kB | 107–112 kB |

---

## 5. Lighthouse 13.9.0 Web Vitals (Mobile Emulation, Slow 4G + 4x CPU Throttling, Live `200` API Hydration)

| Route | Perf Score | FCP (ms) | LCP (ms) | CLS | TBT (ms) | Speed Index (ms) | API Requests Fired |
|---|---:|---:|---:|---:|---:|---:|---:|
| `/login` | 98 | 958 | 958 | 0.000 | 174 | 1498 | 0 |
| `/overview` | 99 | 942 | 942 | 0.000 | 124 | 1484 | 7 (`200`) |
| `/leads` | **92** | 916 | **3304** | **0.037** | 72 | 915 | **9** (`200`) |
| `/messages` | 100 | 923 | 923 | 0.000 | 64 | 1387 | 7 (`200`) |
| `/calls` | 98 | 922 | 922 | **0.095** | 59 | 1363 | 8 (`200`) |
| `/reports` | 100 | 918 | 918 | 0.000 | 58 | 1425 | 6 (`200`) |

> **Note on INP vs TBT:** Lighthouse synthetic lab runs measure **Total Blocking Time (TBT)** as the standard lab proxy for real-user INP; `/login` had the highest TBT (`174 ms`) and `/overview` had `124 ms`. On `/overview`, `/calls`, `/messages`, `/reports`, LCP was captured on the initial text/card before or right around `Loading workspace…` (`Shell.tsx` line 252) because `Shell.tsx` blocks rendering page content until `/me` resolves, creating a mandatory **2-round sequential API waterfall** visible most clearly on `/leads` (**3,304 ms LCP** across 9 API requests!).

---

## 6. Ranked Real Bottlenecks (Priority Order for Phase 1)

1. **Shell-Blocked 2-Wave Client Waterfall (`/leads` 3,304 ms LCP, `/calls` 0.095 CLS):**
   `Shell.tsx` renders plain text `Loading workspace…` until `GET /me` returns, delaying child route data fetching (`/leads`, `/dashboards/overview`, `/calls`) by an entire network RTT. Replacing blocking text with a full skeleton shell + layout-sized card skeletons eliminates CLS (`0.095` -> `0`) and drops perceived/real LCP latency dramatically.
2. **N+1 Queries & Missing Search Indexes at Scale (`scoring.js`, `mobile.js`, `leads.js`, `promotions.js`, `scheduler.js`):**
   - `recomputeAllScores` runs 2 queries per lead (up to 1,000 queries per click).
   - `GET /mobile/commands/pending` runs `N` parallel `isKnownNumberInTenant` queries.
   - `POST /leads/duplicates/merge` runs `7N` sequential queries; `POST /leads/import` checks & inserts 1 row at a time.
   - Search columns (`company`, `campaign`, `ad_set`, `city`, `state`, `phone` normalized digits) lack `pg_trgm` GIN indexes.
3. **Uncached Dashboard Aggregates & Reference Lookups:**
   `GET /dashboards/overview` (p50 `48 ms` local), `GET /dashboards/sales`, `/settings/sources`, `/tags`, `/campaign-categories`, `/team` re-query Postgres on every page visit. Adding 30–60s dashboard aggregate caching (`cacheWrap` / in-memory LRU with write invalidation) + `Cache-Control`/`ETag` avoids redundant Neon roundtrips.
4. **Slow & Non-Streaming AI Chat + No Upstream Retry/Timeout Separation (`ai.js`, `/ai/chat` p95 `3.3s`, max `25.2s`):**
   Naume Bot uses `gpt-4o` (default tier instead of `fast` or streaming) and buffers the full response (`1.2s–25s` wait, zero SSE streaming), causing user-perceived freezes and `502` timeouts under demand spikes.
5. **Oversized Eager Bundles (`admin/dashboard` 218 kB, `crm/web/pipeline` 136 kB):**
   `admin/dashboard` bundles Recharts eagerly (`108 kB` route chunk); `crm/web/pipeline` has `LeadDetailsDrawer` & `AddLead` bundled statically (`26.6 kB`). Dynamic splitting will trim initial JS further.
6. **Offset Pagination & Missing Background Job Queue for Heavy Exports/Imports:**
   Large CSV exports/imports run synchronously in request handlers; deep pages in `/leads` use `OFFSET`. Cursor/keyset support + background job status removes request-timeout risks at scale.
