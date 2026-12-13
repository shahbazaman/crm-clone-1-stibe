# Stibe CRM + Admin

Two separate projects sharing one PostgreSQL database.

| Folder | What | Port |
|---|---|---|
| `database/` | `schema.sql` – 89 tables (names follow the production DB shown in Admin → Database) | – |
| `crm/api` | Node + Express REST API for the CRM, webhooks (Exotel, WhatsApp Cloud, Meta lead ads, web forms) | 4000 |
| `crm/web` | Next.js 15 CRM front-end (cream/maroon brand, light + dark) | 3000 |
| `admin` | Next.js 15 platform admin console (own login, own server routes) | 3100 |

**There is no seeded or demo data anywhere.** A fresh install shows empty states until you create a tenant and connect your integrations.

## Quick start
```bash
docker compose up -d                                   # Postgres + Redis (or use your own Postgres 15+)
cd crm/api && cp .env.example .env && npm install
export $(grep -v '^#' .env | xargs)                    # or use your process manager
npm run migrate                                        # applies database/schema.sql
npm start                                              # API on :4000

# create the platform super-admin and your first tenant
cd ../../admin && cp .env.example .env.local && npm install
DATABASE_URL=postgres://stibe:stibe@localhost:5432/stibe_crm npm run bootstrap -- root@yourco.com 'StrongPass123' "Your Name"
npm run dev                                            # Admin on :3100 → Tenants → New Tenant

cd ../crm/web && cp .env.example .env.local && npm install && npm run dev   # CRM on :3000, log in as the tenant admin
```
Or create a tenant without the UI: `cd crm/api && npm run create-tenant -- "Company" slug admin@company.com 'Password1!' "Admin Name"`.

## Connecting integrations (CRM → Settings, per tenant)
- **Exotel**: Settings → Exotel (SID, API key/token, ExoPhone). In Exotel set the call StatusCallback to `https://<api>/api/webhooks/exotel/<tenant-id>`. Each agent needs a phone number (Team → Add Member) for click-to-call.
- **WhatsApp Cloud API**: Settings → WhatsApp Connections (phone-number ID, WABA ID, permanent token). Webhook URL `https://<api>/api/webhooks/whatsapp`, verify token is shown after connecting. Set `META_APP_SECRET` to verify signatures.
- **Meta lead ads / Ads Manager**: Settings → Facebook / Meta, paste a token (leads_retrieval, pages_show_list, pages_manage_metadata, ads_read, ads_management), pick the Page and Ad account. Lead webhook: `https://<api>/api/webhooks/meta` (set `META_VERIFY_TOKEN`).
- **AI (Enceladus, call analysis, WhatsApp polish/auto-reply, ad suggestions)**: Admin → Settings → AI (Groq default, Gemini fallback), or per tenant.
- **Email (password reset)**: Admin → Settings → Email / SMTP. **Razorpay payment links**: Admin → Settings → Billing.
- **Web forms**: Settings → Web Forms gives a public POST endpoint.

## Tests
`cd crm/api && DATABASE_URL=... npm test` – 45 end-to-end checks against a real database (auth, leads, stages, reminders, calls webhook, payments, dashboards, reports, team, integrations encryption, trash, work activity).

## Production notes
Put the API and both web apps behind HTTPS; set strong `JWT_SECRET`/`ENCRYPTION_KEY` (same in API and admin); run `npm run build && npm start` for the Next apps; back up Postgres.
