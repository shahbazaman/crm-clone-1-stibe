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

## 2. Scale Benchmark on Synthetic Local Dataset (`50,000 leads`, `200,000 WhatsApp messages`, `100,000 call logs`)

> **IMPORTANT:** This dataset is **100% synthetic, untracked, and local only** (seeded temporarily in local WSL Postgres inside an isolated `bench-50k-local` tenant and never pushed to or executed against the production Neon database). An 8-second Postgres `statement_timeout` was set on the benchmark harness after an unconstrained `/dashboards/overview` call ran `206.6 seconds` and exhausted local DB resources.

### API Latency at 50k / 200k / 100k Scale (Before Phase 1)

| Endpoint | HTTP Status | Iters | p50 (ms) | p95 (ms) | Max (ms) | Response Size |
|---|---|---:|---:|---:|---:|---:|
| `GET /leads?limit=25` (`page=0`) | 200 | 15 | 19.1 | 33.1 | 33.1 | 17.0 kB |
| `GET /leads?limit=25&page=1500` (`OFFSET 37500`) | 200 | 15 | **45.0** | **57.4** | 57.4 | 17.2 kB |
| `GET /leads?q=49999` (`ILIKE`) | 200 | 15 | 14.6 | 31.3 | 31.3 | 0.7 kB |
| `GET /leads?q=Org%20199` (unindexed `company ILIKE`) | 200 | 15 | **33.8** | 38.8 | 38.8 | 16.9 kB |
| `GET /search?q=98000499` (`regexp_replace` digits) | 200 | 15 | 19.5 | 29.8 | 29.8 | 1.2 kB |
| `GET /calls?range=30d&page=0` | 200 | 15 | 34.5 | 45.2 | 45.2 | 34.5 kB |
| `GET /calls?range=30d&page=2000` (`OFFSET 50000`) | 200 | 15 | **113.6** | **157.8** | 157.8 | 25 B |
| `GET /dashboards/overview?range=30d` | **500 / 504** | 1 | **> 8,000** *(9,914 ms HTTP timeout; 206,564 ms unconstrained)* | **> 8,000** | 206,564.5 | Timeout |
| `GET /dashboards/sales?range=30d` | 200 | 3 | **2,546.8** | **2,660.8** | 2,660.8 | 7.5 kB |
| `GET /whatsapp/conversations?q=24999` (200k msgs) | 200 | 5 | **73.4** | **94.3** | 94.3 | 0.2 kB |

### `EXPLAIN (ANALYZE, BUFFERS)` at 50k / 200k / 100k Scale

| Query Label | Plan (ms) | Exec (ms) | Top Node | Shared Buffer Hits | Key Finding |
|---|---:|---:|---|---:|---|
| `leads_page_0` | 0.25 | 0.05 | `Limit` | **28** | Fast index scan |
| `leads_deep_offset_37500` | 0.25 | **12.03** | `Limit` | **14,625** | **522x more buffer blocks scanned** vs page 0 — justifies keyset pagination |
| `leads_search_company_ilike` | 0.52 | 9.04 | `Limit` | **5,224** | Unindexed `company` triggers seq/filter buffer scan |
| `wa_conv_search` (200k msgs) | 0.37 | **75.91** | `Unique` | **5,215** | Unindexed `wa_number ILIKE` scan |
| `calls_summary_30d` (100k calls) | 0.22 | **28.38** | `Aggregate` | **2,394** | Full 30d partition agg without cache |
| `dashboard_sales_channels` | 0.35 | **47.47** | `Aggregate` | **1,574** | Lead × WA cross-aggregation |

## 2B. Initial Small-Seed Database Check & `pg_stat_statements` Status
- **`pg_stat_statements`:** Not enabled on the local WSL Postgres instance (`relation "pg_stat_statements" does not exist`). Section 5 of Phase 1 documents how to enable it on Neon and adds a read-only Admin view.
- Earlier small-seed (`200` leads / `100` calls) `EXPLAIN ANALYZE` ran `< 0.3 ms` everywhere — masking the catastrophic `users LEFT JOIN leads LEFT JOIN exotel_call_logs` Cartesian explosion (`50,000 × 100,000 = 5B intermediate rows`) exposed by the 50k benchmark.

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

1. **`/dashboards/overview` (`> 8s` timeout / `206s` crash) & `/dashboards/sales` (`2.55s` p50) Cartesian Joins + Sequential Queries:**
   `overview` joins `users LEFT JOIN leads LEFT JOIN exotel_call_logs` (`50k × 100k = 5B intermediate rows` per agent!) and runs 11 sequential queries; `sales` joins `users LEFT JOIN leads LEFT JOIN whatsapp_messages` across 200k messages, and `cacheWrap()` bypasses caching completely when `REDIS_URL` is absent.
2. **Shell-Blocked 2-Wave Client Waterfall (`/leads` 3,304 ms LCP, `/calls` 0.095 CLS):**
   `Shell.tsx` renders plain text `Loading workspace…` until `GET /me` returns, delaying child route data fetching (`/leads`, `/dashboards/overview`, `/calls`) by an entire network RTT.
3. **Deep `OFFSET` Scanning & Unindexed `ILIKE` Search Columns (`50k` leads / `100k` calls / `200k` messages):**
   `/calls?page=2000` slows to `113.6 ms` p50 (`157.8 ms` p95) and `/leads?page=1500` reads `14,625` shared buffer pages (`522x` page 0); `company`, `campaign`, `ad_set`, `city`, `state`, `phone` digits, and `whatsapp_messages` lack `pg_trgm` GIN indexes.
4. **Slow & Non-Streaming AI Chat (`ai.js`, `/ai/chat` p50 `1.24s`, p95 `3.32s`, max `25.2s`):**
   Naume Bot uses heavyweight model tier (`openai/gpt-4o`) without streaming or fast routing.
5. **N+1 Backend Loops (`scoring.js`, `mobile.js`, `leads.js`, `promotions.js`, `scheduler.js`) & Uncached Reference Lists:**
   `recomputeAllScores`, `/commands/pending`, `duplicates/merge`, `import`, and static settings (`sources`, `tags`, `team`) hit Postgres repeatedly.
6. **Oversized Eager Bundles (`admin/dashboard` 218 kB, `crm/web/pipeline` 136 kB).**
